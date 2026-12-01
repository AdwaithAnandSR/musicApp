import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import vm from "node:vm";

export const loadPlayerModule = async (filePath, stubs) => {
  const context = vm.createContext({ console });
  const modules = new Map();

  const load = async (resolvedPath) => {
    if (modules.has(resolvedPath)) return modules.get(resolvedPath);

    const source = await readFile(resolvedPath, "utf8");
    const module = new vm.SourceTextModule(source, {
      context,
      identifier: pathToFileURL(resolvedPath).href,
    });
    modules.set(resolvedPath, module);

    await module.link(async (specifier) => {
      if (specifier in stubs) {
        const exports = stubs[specifier];
        return new vm.SyntheticModule(
          Object.keys(exports),
          function initialize() {
            for (const [name, value] of Object.entries(exports)) {
              this.setExport(name, value);
            }
          },
          { context, identifier: `stub:${specifier}` },
        );
      }

      if (specifier.startsWith(".")) {
        return load(path.resolve(path.dirname(resolvedPath), specifier));
      }

      throw new Error(`Missing stub for ${specifier}`);
    });

    return module;
  };

  const module = await load(filePath);
  await module.evaluate();
  return module.namespace;
};
