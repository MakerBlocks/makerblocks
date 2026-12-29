const fs = require('fs');
const os = require('os');
const path = require('path');
const webpack = require('webpack');

// Plugins
const CopyWebpackPlugin = require('copy-webpack-plugin');
const HtmlWebpackPlugin = require('html-webpack-plugin');

const ScratchWebpackConfigBuilder = require('scratch-webpack-configuration');

// OpenBlock / MakerBlocks: the editor's version, from git (the About box shows it)
const {buildVersion} = require('./scripts/makerblocks-build-version');

// const STATIC_PATH = process.env.STATIC_PATH || '/static';

const commonHtmlWebpackPluginOptions = {
    // Google Tag Manager ID
    // Looks like 'GTM-XXXXXXX'
    gtm_id: process.env.GTM_ID || '',

    // Google Tag Manager env & auth info for alterative GTM environments
    // Looks like '&gtm_auth=0123456789abcdefghijklm&gtm_preview=env-00&gtm_cookies_win=x'
    // Taken from the middle of: GTM -> Admin -> Environments -> (environment) -> Get Snippet
    // Blank for production
    gtm_env_auth: process.env.GTM_ENV_AUTH || ''
};

// OpenBlock / MakerBlocks: the C++ compiler for MakeCode extensions (src/lib/packs/clang-toolchain.js). The site serves
// the release toolchain/clang-wasm.json pins at static/toolchain/clang/<tag>/; the development server serves a local
// build from MAKERBLOCKS_TOOLCHAIN_DIR (default ~/.cache/makerblocks/clang-wasm, made by
// tools/makecode-import/clang-wasm/package.sh) at the same path, checked against the SHA256SUMS there.
const clangPin = require('../../../toolchain/clang-wasm.json');
const devToolchainDir = process.env.MAKERBLOCKS_TOOLCHAIN_DIR ||
    path.join(os.homedir(), '.cache', 'makerblocks', 'clang-wasm');
const devToolchain = process.env.NODE_ENV !== 'production' &&
    fs.existsSync(path.join(devToolchainDir, 'clang.wasm.gz'));
// The ESP32 boards' back ends and the simulator's (toolchain/clang-wasm-xtensa.json, -riscv, -wasm), the same way: the
// development server serves MAKERBLOCKS_TOOLCHAIN_DIR_XTENSA / _RISCV / _WASM (a clang.wasm.gz, the ESP header bundles
// and a SHA256SUMS listing them) when they exist.
const moreToolchains = ['xtensa', 'riscv', 'wasm'].map(backend => {
    const pin = require(`../../../toolchain/clang-wasm-${backend}.json`);
    const dir = process.env[`MAKERBLOCKS_TOOLCHAIN_DIR_${backend.toUpperCase()}`] ||
        path.join(os.homedir(), '.cache', 'makerblocks', `clang-wasm-${backend}`, 'out');
    const dev = process.env.NODE_ENV !== 'production' && fs.existsSync(path.join(dir, 'clang.wasm.gz'));
    return {backend, pin, dir, dev};
});

// OpenBlock / MakerBlocks: the parts listing (docs/design-parts-catalogue.md) that src/lib/wiring/listing.js loads as a
// chunk of its own under the name `makerblocks-parts-listing`: `parts/listing.json` of @makerblocks/boards, or an empty
// listing in a checkout without that file. MAKERBLOCKS_PARTS_LISTING names another file (a listing being made).
const partsListingFile = process.env.MAKERBLOCKS_PARTS_LISTING ||
    path.join(path.dirname(require.resolve('@makerblocks/boards/package.json')), 'parts', 'listing.json');
const partsListing = fs.existsSync(partsListingFile) ?
    path.resolve(partsListingFile) : path.resolve(__dirname, 'src/lib/wiring/listing-empty.json');

const cssModuleExceptions = [
    /\.raw\.css$/, // Allow for overriding CSS classes from libraries
    /[\\/]driver\.js[\\/].*\.css$/ // driver.js CSS
];

const baseConfig = new ScratchWebpackConfigBuilder(
    {
        rootPath: path.resolve(__dirname),
        enableReact: true,
        enableTs: true,
        shouldSplitChunks: false,
        cssModuleExceptions
    })
    .setTarget('browserslist')
    .merge({
        output: {
            assetModuleFilename: 'static/assets/[name].[hash][ext][query]',
            library: {
                name: 'GUI',
                type: 'umd2'
            },
            // Do not clean the JS files before building as we have two outputs to the same
            // dist directory (the regular and the standalone version)
            clean: false
        },
        resolve: {
            alias: {
                'makerblocks-parts-listing$': partsListing
            },
            fallback: {
                Buffer: require.resolve('buffer/'),
                stream: require.resolve('stream-browserify')
            },
            symlinks: false
        },
        // OpenBlock / MakerBlocks: the TypeScript compiler (the MakeCode importer's lazy chunk) has a `require()` of a
        // computed name on its Node-only path, which webpack reports on every build.
        ignoreWarnings: [{
            module: /[\\/]node_modules[\\/]typescript[\\/]lib[\\/]typescript\.js$/,
            message: /Critical dependency: the request of a dependency is an expression/
        }]
    })
    .addModuleRule({
        test: /\.[cm]?jsx?$/,
        include: [
            /node_modules[\\/]@scratch[\\/]scratch-paint[\\/]src[\\/]/
        ],
        loader: 'babel-loader',
        options: {
            presets: [
                '@babel/preset-env',
                '@babel/preset-react'
            ]
        }
    })
    .addModuleRule({
        // OpenBlock / MakerBlocks: the simulator's physics asks for this only when it runs in Node
        test: /[\\/]@mujoco[\\/]mujoco[\\/]mujoco\.js$/,
        resolve: {fallback: {module: false}}
    })
    .addModuleRule({
        test: /\.(svg|png|wav|mp3|gif|jpg)$/,
        resourceQuery: /^$/, // reject any query string
        type: 'asset' // let webpack decide on the best type of asset
    })
    .addPlugin(new webpack.DefinePlugin({
        'process.env.DEBUG': Boolean(process.env.DEBUG),
        'process.env.GA_ID': `"${process.env.GA_ID || 'UA-000000-01'}"`,
        'process.env.GTM_ENV_AUTH': `"${process.env.GTM_ENV_AUTH || ''}"`,
        'process.env.GTM_ID': process.env.GTM_ID ? `"${process.env.GTM_ID}"` : null,
        'process.env.MAKERBLOCKS_BUILD': JSON.stringify(buildVersion()),
        'process.env.MAKERBLOCKS_CLANG_PIN': JSON.stringify(Object.assign({}, clangPin, {dev: devToolchain})),
        'process.env.MAKERBLOCKS_CLANG_PINS': JSON.stringify(Object.fromEntries(moreToolchains.map(
            ({backend, pin, dev}) => [backend, Object.assign({}, pin, {dev})])))
    }))
    .addPlugin(new CopyWebpackPlugin({
        patterns: [
            {
                from: '../../node_modules/scratch-blocks/media',
                to: 'static/blocks-media/default'
            },
            {
                from: '../../node_modules/scratch-blocks/media',
                to: 'static/blocks-media/high-contrast'
            },
            {
                // overwrite some of the default block media with high-contrast versions
                // this entry must come after copying scratch-blocks/media into the high-contrast directory
                from: 'src/lib/settings/color-mode/high-contrast/blocks-media',
                to: 'static/blocks-media/high-contrast',
                force: true
            },
            {
                context: '../../node_modules/@scratch/scratch-vm/dist/web',
                from: 'extension-worker.{js,js.map}',
                noErrorOnMissing: true
            },
            {
                context: '../../node_modules/@scratch/scratch-storage/dist/web',
                from: 'chunks/fetch-worker.*.{js,js.map}',
                noErrorOnMissing: true
            },
            {
                context: '../../node_modules/@scratch/scratch-storage/dist/web',
                from: 'chunks/vendors-*.{js,js.map}',
                noErrorOnMissing: true
            },
            {
                from: '../../node_modules/@mediapipe/face_detection',
                to: 'chunks/mediapipe/face_detection'
            },
            {
                // OpenBlock / MakerBlocks: the firmware descriptions native modules link against (one per ABI)
                from: path.join(path.dirname(require.resolve('@makerblocks/native-build/package.json')), 'firmware'),
                to: 'static/toolchain/native-build',
                noErrorOnMissing: true
            },
            {
                // the simulator's own, with the headers
                from: 'makerblocks-simulator.*',
                context: path.join(path.dirname(require.resolve('@makerblocks/simulator/package.json')), 'wasm'),
                to: 'static/toolchain/native-build'
            }
        ]
    }));

const devStatic = [
    ...(devToolchain ? [{dir: devToolchainDir, tag: clangPin.tag}] : []),
    ...moreToolchains.filter(({dev}) => dev).map(({dir, pin}) => ({dir, tag: pin.tag}))
];
if (devStatic.length) {
    baseConfig.merge({
        devServer: {
            static: devStatic.map(({dir, tag}) => ({
                directory: dir,
                publicPath: `/static/toolchain/clang/${tag}`,
                watch: false
            }))
        }
    });
}

if (!process.env.CI) {
    baseConfig.addPlugin(new webpack.ProgressPlugin());
}

// build the shipping library in `dist/`
const distConfig = baseConfig.clone()
    .merge({
        entry: {
            'scratch-gui': path.join(__dirname, 'src/index.ts')
        },
        output: {
            // We need the public path to be relative, because of scratch-desktop and scratch-android
            // - if the publicPath is static here (defaults to `/`), they are unable to load their assets,
            // which depend on a relative path resolution.
            // (e.g. `/tmp/*path-to-packaged-dist*/static/assets` in scratch-desktop)
            publicPath: 'auto',
            path: path.resolve(__dirname, 'dist')
        }
    })
    .addExternals(['react', 'react-dom', 'redux', 'react-redux'])
    .addPlugin(
        new CopyWebpackPlugin({
            patterns: [
                {
                    from: 'src/lib/libraries/*.json',
                    to: 'libraries',
                    flatten: true
                }
            ]
        })
    );

// build the shipping library in `dist/` bundled with react, react-dom, redux, etc.
const distStandaloneConfig = baseConfig.clone()
    .merge({
        entry: {
            'scratch-gui-standalone': path.join(__dirname, 'src/index-standalone.tsx')
        },
        output: {
            path: path.resolve(__dirname, 'dist')
        }
    });

// build the examples and debugging tools in `build/`
const buildConfig = baseConfig.clone()
    .enableDevServer(process.env.PORT || 8601)
    .merge({
        entry: {
            gui: './src/playground/index.jsx',
            guistandalone: './src/playground/standalone.jsx',
            blocksonly: './src/playground/blocks-only.jsx',
            compatibilitytesting: './src/playground/compatibility-testing.jsx',
            player: './src/playground/player.jsx'
        },
        output: {
            path: path.resolve(__dirname, 'build'),

            // This output is loaded using a file:// scheme from the local file system.
            // Having `publicPath: '/'` (the default) means the `gui.js` file in `build/index.html`
            // would be looked for at the root of the filesystem, which is incorrect.
            // Hence, we're resetting the public path to be relative.
            publicPath: ''
        }
    })
    .addPlugin(new HtmlWebpackPlugin({
        ...commonHtmlWebpackPluginOptions,
        chunks: ['gui'],
        template: 'src/playground/index.ejs',
        title: 'MakerBlocks' // OpenBlock / MakerBlocks
    }))
    .addPlugin(new HtmlWebpackPlugin({
        ...commonHtmlWebpackPluginOptions,
        chunks: ['guistandalone'],
        filename: 'standalone.html',
        template: 'src/playground/index.ejs',
        title: 'MakerBlocks: Standalone Mode' // OpenBlock / MakerBlocks
    }))
    .addPlugin(new HtmlWebpackPlugin({
        ...commonHtmlWebpackPluginOptions,
        chunks: ['blocksonly'],
        filename: 'blocks-only.html',
        template: 'src/playground/index.ejs',
        title: 'MakerBlocks: Blocks Only' // OpenBlock / MakerBlocks
    }))
    .addPlugin(new HtmlWebpackPlugin({
        ...commonHtmlWebpackPluginOptions,
        chunks: ['compatibilitytesting'],
        filename: 'compatibility-testing.html',
        template: 'src/playground/index.ejs',
        title: 'MakerBlocks: Compatibility Testing' // OpenBlock / MakerBlocks
    }))
    .addPlugin(new HtmlWebpackPlugin({
        ...commonHtmlWebpackPluginOptions,
        chunks: ['player'],
        filename: 'player.html',
        template: 'src/playground/index.ejs',
        title: 'MakerBlocks: Player' // OpenBlock / MakerBlocks
    }))
    .addPlugin(new CopyWebpackPlugin({
        patterns: [
            {
                from: 'static',
                to: 'static'
            },
            {
                from: 'extensions/**',
                to: 'static',
                context: 'src/examples'
            },
            {
                // OpenBlock / MakerBlocks: bundled board folders (manifest, blocks, icon, firmware images)
                from: path.join(path.dirname(require.resolve('@makerblocks/boards/package.json')), 'boards'),
                to: 'static/boards'
            },
            {
                // OpenBlock / MakerBlocks: bundled block packs (pack.json, blocks, icon, driver)
                from: path.join(path.dirname(require.resolve('@makerblocks/boards/package.json')), 'packs'),
                to: 'static/packs'
            }
        ]
    }));

// Skip building `dist/` unless explicitly requested
// It roughly doubles build time and isn't needed for `scratch-gui` development
// If you need non-production `dist/` for local dev, such as for `scratch-www` work, you can run something like:
// `BUILD_MODE=dist npm run build`
const buildDist = process.env.NODE_ENV === 'production' || process.env.BUILD_MODE === 'dist';

let config;
switch (process.env.BUILD_TYPE) {
case 'dist': config = distConfig.get(); break;
case 'dist-standalone': config = distStandaloneConfig.get(); break;
default: config = buildConfig.get(); break;
}

module.exports = buildDist ? config : buildConfig.get();
