import {existsSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';

const require = createRequire(import.meta.url);
const babel = require('@babel/core');
const reactNativeStub = new URL('./react-native-test-stub.mjs', import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'react-native') {
    return {
      url: reactNativeStub,
      format: 'module',
      shortCircuit: true,
      importAttributes: {},
    };
  }

  if (
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    !/\.[cm]?[jt]s$/.test(specifier)
  ) {
    const parentPath = fileURLToPath(context.parentURL);
    const candidate = new URL(`${specifier}.ts`, pathToFileURL(parentPath)).href;

    if (existsSync(fileURLToPath(candidate))) {
      return {url: candidate, format: 'module', shortCircuit: true};
    }
  }

  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url === reactNativeStub) {
    return {
      format: 'module',
      shortCircuit: true,
      source: `
export const AppState = {
  addEventListener: () => ({remove: () => {}}),
};
`,
    };
  }

  if (!url.endsWith('.ts')) {
    return nextLoad(url, context);
  }

  const filename = fileURLToPath(url);
  const source = readFileSync(filename, 'utf8');

  const transformed = await babel.transformAsync(source, {
    filename,
    presets: [
      [require('@babel/preset-typescript'), {onlyRemoveTypeImports: true}],
      [require('@babel/preset-env'), {targets: {node: 'current'}, modules: false}],
    ],
  });

  return {
    format: 'module',
    shortCircuit: true,
    source: transformed?.code ?? '',
  };
}
