'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const debug = require('debug')('psitransfer:db');
const config = require('../config');
const events = require('./events');

// Buckets are kept in this order, so it is the same before and after a restart: the token in
// an archive link is a hash of the keys as they are listed.
function isAfter(a, b) {
  const byAge = (+a.metadata?.createdAt || 0) - (+b.metadata?.createdAt || 0);
  return byAge > 0 || (byAge === 0 && a.key > b.key);
}

module.exports = class DB {

  constructor(uploadDir, store) {
    this.initialized = false;
    // false while the files found by init() are read
    this.loaded = false;
    this.ready = null;
    this.db = Object.create(null);
    // fids of one-time files with a running download
    this.claims = new Set();

    this.uploadDir = uploadDir;
    this.store = store;

    // delete expired files
    const gc = () => {
      let sid, f, expires;
      for (sid of Object.keys(this.db)) {
        const bucket = this.db[sid];
        if (!Array.isArray(bucket)) continue;
        for (f of bucket.slice()) {
          const fid = `${sid}++${f.key}`;
          if (this.claims.has(fid) || (this.store.appending && this.store.appending.has(fid))) {
            continue;
          }

          // expire on maxAge
          expires = (+f.metadata.createdAt) + (config.maxAge * 1000) - Date.now();

          // respect one-time downloads
          if(expires > 0 && Number.isInteger(+f.metadata.retention)) {
            expires = (+f.metadata.createdAt) + (+f.metadata.retention * 1000) - Date.now();
          }

          if(expires <= 0) {
            debug(`Expired ${fid}`);
            const partial = f.isPartial;
            this.remove(sid, f.key)
              .then(() => events.expired(fid, partial))
              .catch(e => events.failed('transfer.expiry', e, fid));
          }
        }
      }
    };
    setInterval(gc, 60 * 1000).unref();

  }


  /**
   * Throws if the upload directory cannot be read. The files in it are read afterwards:
   * until `ready` resolves (it never rejects), a bucket may be missing or look unlocked.
   */
  init() {
    if(this.initialized) return;
    this.initialized = true;

    try {
      this.ready = this._sync().then(() => { this.loaded = true; });
    } catch(e) {
      this.initialized = false;
      events.storageError('load', e);
      e.message = `db initialization failed with error ${e.message}`;
      throw e;
    }
  }


  /**
   * @private
   * @returns {Promise} resolves when every file is loaded or reported as unreadable
   */
  _sync() {
    fs.mkdirSync(this.uploadDir, { recursive: true });

    return Promise.all(fs.readdirSync(this.uploadDir).flatMap(sid => this._import(sid)));
  }


  /**
   * @private
   * @returns {Promise[]} one for each file
   */
  _import(sid) {
    const p = path.resolve(this.uploadDir, sid);
    const stat = fs.statSync(p);
    if(!stat.isDirectory()) return [];

    return fs.readdirSync(p).filter(key => path.extname(key) === '').map(async (key) => {
      try {
        let info = await this.store.info(`${sid}++${key}`);
        this.add(sid, key, info);
      } catch(e) {
        events.failed('transfer.load', e, `${sid}++${key}`);
      }
    });
  }


  add(sid, key, data) {
    if(!this.initialized) throw new Error('DB not initialized_');
    if(!this.db[sid]) this.db[sid] = [];
    data.key = key;
    const old = this.db[sid].findIndex(i => i.key === key);
    if(old !== -1) {
      this.db[sid].splice(old, 1, data);
      debug(`Updated ${sid}++${key}`);
    } else {
      let i = this.db[sid].length;
      while(i > 0 && isAfter(this.db[sid][i - 1], data)) i--;
      this.db[sid].splice(i, 0, data);
      debug(`Added ${sid}++${key}`);
    }
  }


  async remove(sid, key) {
    if(!this.initialized) throw new Error('DB not initialized');
    debug(`Remove ${sid}++${key}`);
    await this.store.del(sid + '++' + key);
    // tolerate concurrent removal of the same file
    const bucket = this.get(sid);
    if(!bucket) return;
    const i = bucket.findIndex(item => item.key === key);
    if(i === -1) return;
    bucket.splice(i, 1);
    if(bucket.length === 0) {
      delete this.db[sid];
      try {
        await fsp.rmdir(path.resolve(this.uploadDir, sid));
      } catch(e) {
        if(e.code !== 'ENOENT' && e.code !== 'ENOTEMPTY') throw e;
      }
    }
  }


  /** @returns {number|false} how many files were removed, false for an unknown bucket */
  async removeBucket(sid) {
    const bucket = this.get(sid);
    if (!bucket) return false;
    const keys = bucket.map(item => item.key);
    await Promise.all(keys.map(key => this.remove(sid, key)));
    return keys.length;
  }


  /**
   * Atomically claim a file for a one-time download.
   * Must stay synchronous: no await between check and set.
   * @returns {boolean} false if already claimed or not (anymore) in the db
   */
  claim(sid, key) {
    const fid = `${sid}++${key}`;
    if(this.claims.has(fid)) return false;
    const bucket = this.get(sid);
    if(!bucket || !bucket.some(item => item.key === key)) return false;
    this.claims.add(fid);
    return true;
  }


  release(sid, key) {
    this.claims.delete(`${sid}++${key}`);
  }


  isClaimed(sid, key) {
    return this.claims.has(`${sid}++${key}`);
  }


  async updateLastDownload(sid, key) {
    debug(`Update last download ${sid}++${key}`);
    const bucket = this.get(sid);
    if (!bucket) return;
    const data = bucket.find(item => item.key === key);
    if(!data) return;
    data.metadata.lastDownload = Date.now();
    data.metadata.downloadCount = (+data.metadata.downloadCount || 0) + 1;
    await this.store.update(`${sid}++${key}`, data);
  }


  async updateMetadata(sid, key, data) {
    debug(`Update metadata ${ sid }++${ key }`);
    const bucket = this.get(sid);
    if (!bucket) return;
    const file = bucket.find(item => item.key === key);
    if (!file) return;
    file.metadata = { ...file.metadata, ...data };
    await this.store.update(`${ sid }++${ key }`, file);
  }

  async lock(sid) {
    const files = this.get(sid);
    if(!files) return;
    await Promise.all(files.map(async file => {
      await this.updateMetadata(sid, file.key, { buckedLocked: true });
    }));
  }

  isLocked(sid) {
    const files = this.get(sid);
    if(!files) return false;
    return files.some(file => file.metadata.buckedLocked);
  }

  get(sid) {
    return this.db[sid];
  }

  bucketSize(sid) {
    const bucket = this.get(sid);
    if(!bucket) return 0;
    return bucket.reduce((v, file) => v + +file.metadata.uploadLength, 0);
  }

};