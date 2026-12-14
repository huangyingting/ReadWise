// The app consumes `@readwise/contracts` straight from the repository's
// `packages/contracts` source. The repo root is not a package-manager
// workspace, so Metro is told about that folder explicitly.
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const contractsRoot = path.resolve(projectRoot, "../../packages/contracts");

const config = getDefaultConfig(projectRoot);

config.watchFolders = [contractsRoot];

const resolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === "@readwise/contracts") {
    return { type: "sourceFile", filePath: path.join(contractsRoot, "src/index.ts") };
  }
  // The contract package has no node_modules of its own; resolve its
  // dependencies (zod) from this app so there is exactly one copy.
  const bare = !moduleName.startsWith(".") && !path.isAbsolute(moduleName);
  const fromContracts = bare && context.originModulePath.startsWith(contractsRoot);
  const nextContext = fromContracts
    ? { ...context, originModulePath: path.join(projectRoot, "package.json") }
    : context;
  return resolveRequest
    ? resolveRequest(nextContext, moduleName, platform)
    : nextContext.resolveRequest(nextContext, moduleName, platform);
};

module.exports = config;
