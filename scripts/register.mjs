import { register, registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// `register()` loads ts-loader.mjs in the customization thread. TSX loading
// must be registered synchronously in the main thread so component tests can
// import real TSX server components.
registerHooks({
  load(url, context, nextLoad) {
    if (!url.endsWith(".tsx")) return nextLoad(url, context);
    const source = readFileSync(fileURLToPath(url), "utf8");
    const result = ts.transpileModule(source, {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        allowSyntheticDefaultImports: true,
      },
      reportDiagnostics: false,
    }).outputText;
    return { format: "module", shortCircuit: true, source: result };
  },
});

register("./ts-loader.mjs", import.meta.url);
