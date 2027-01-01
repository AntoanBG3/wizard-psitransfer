const fs = require('node:fs');
const path = require('node:path');
const app = path.resolve(__dirname, '../app');
const fromApp = require('node:module').createRequire(path.join(app, 'package.json'));
const webpack = fromApp('webpack');
const pug = fromApp('pug');
if (!process.argv[2]) throw Error('Run node demo/build.cjs NEW_DIRECTORY from the repository root');
const out = path.resolve(process.argv[2]);
fs.mkdirSync(out);
const copy = (src, dest) => fs.copyFileSync(src, path.join(out, dest));
for (const name of ['styles.css', 'icon.svg', 'transfer.png']) copy('public/assets/' + name, name);
// The demo switches views without navigating. Let the existing toolbar follow the active view.
const source = fs.readFileSync('public/assets/wizard.js', 'utf8');
const toolbar = source.replace('var s = pages[page]();', `page = body.classList.contains('page-upload') ? 'page-upload' : 'page-download';
    var s = pages[page]();`);
if (toolbar === source) throw Error('Update the demo toolbar for the current wizard.js');
fs.writeFileSync(path.join(out, 'wizard.js'), toolbar);
fs.mkdirSync(path.join(out, '98'));
for (const name of ['98.css', 'LICENSE', 'ms_sans_serif.woff2', 'ms_sans_serif_bold.woff2',
  'ms_sans_serif.woff', 'ms_sans_serif_bold.woff']) {
  copy('public/assets/98/' + name, '98/' + name);
}
copy('LICENSE', 'LICENSE');
copy('demo/node_modules/fflate/LICENSE', 'fflate-LICENSE');
copy('demo/demo.css', 'demo.css');
fs.writeFileSync(path.join(out, '.nojekyll'), '');
fs.writeFileSync(path.join(out, 'index.html'), pug.renderFile('demo/index.pug', { assetsUrl: '.' }));

process.env.NODE_ENV = 'production';
process.chdir(app);
const config = require('../app/webpack.config.js');
config.entry = { demo: path.join(__dirname, 'demo.js') };
config.output.path = out;
config.devtool = false;
// Inline the bundled postcards so even same-origin uploads can be blocked by CSP.
config.module.rules = config.module.rules.filter(rule => !rule.test.test('sample.png'));
config.module.rules.push({ test: /\.png$/, type: 'asset/inline' });
config.resolve.modules = ['node_modules', path.join(app, 'node_modules')];
webpack(config, (error, stats) => {
  if (error) throw error;
  if (stats.hasErrors()) throw Error(stats.toString({ all: false, errors: true }));
});
