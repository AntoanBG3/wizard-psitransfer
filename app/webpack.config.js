const path = require('path');
const webpack = require('webpack');
const BundleAnalyzerPlugin = require("webpack-bundle-analyzer").BundleAnalyzerPlugin;
const { VueLoaderPlugin } = require('vue-loader');
const execSync = require('child_process').execSync;

let commitShaId;

try {
  commitShaId = '#' + execSync('git rev-parse HEAD').toString().substr(0, 10);
}
catch (e) {
}

const mode = process.env.NODE_ENV || 'development';

module.exports = {
  mode,
  entry: {
    upload: './src/upload.js',
    download: './src/download.js',
    admin: './src/admin.js',
  },
  output: {
    path: path.resolve(__dirname, '../public/app'),
    // wizard: lazy chunks load from wherever the entry script came from, so they get the
    // versioned, long-cached URL too
    publicPath: 'auto',
    filename: '[name].js',
    chunkFilename: '[name].js'
  },
  optimization: {
    splitChunks: {
      chunks: 'all',
      minChunks: 2,
      // share a module even when the pages use different parts of it, like Vue
      usedExports: false,
      name: 'common'
    }
  },
  devtool: 'source-map',
  // devtool: 'none',
  module: {
    rules: [
      {
        test: /\.vue$/,
        loader: 'vue-loader',
        // keep the spaces between elements, as the layout expects them
        options: { compilerOptions: { whitespace: 'preserve' } },
      },
      {
        test: /\.js$/,
        exclude: /node_modules\/(?!drag-drop\/).*/,
        use: {
          loader: 'babel-loader',
          options: {
            presets: [['@babel/preset-env', {
              modules: false,
              useBuiltIns: false,
              // wizard: browsers with native async/await and ES2020; the IE 11 build was a
              // quarter larger and needed regenerator-runtime
              targets: "chrome >= 87, edge >= 88, firefox >= 78, safari >= 14, ios >= 14",
            }]],
          }
        }
      },
      {
        test: /\.pug$/,
        // `<template lang="pug">` in Vue components
        loader: 'pug-plain-loader',
      },
    ]
  },
  resolve: {
    alias: {
      // the package's own source: its default build is compiled to ES5 and 29 kB larger
      'tus-js-client$': 'tus-js-client/lib/browser/index.js'
    }
  },
  plugins: [
    new VueLoaderPlugin(),
    new webpack.DefinePlugin({
      'process.env.NODE_ENV': JSON.stringify(mode),
      __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
      PSITRANSFER_VERSION: JSON.stringify(process.env.PSITRANSFER_VERSION || commitShaId || 'dev')
    }),
  ],
  devServer: {
    historyApiFallback: true,
    host: '0.0.0.0',
    proxy: [
      // Proxy requests to BE in DEV mode
      // https://webpack.github.io/docs/webpack-dev-server.html#proxy
      {
        context: ['/**'],
        target: 'http://localhost:3000/'
      }
    ]
  },
  performance: {
    hints: false
  },
};

if (process.env.ANALYZE) {
  module.exports.plugins.push(new BundleAnalyzerPlugin());
}
