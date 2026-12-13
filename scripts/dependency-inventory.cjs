// Inventory the locked tree, including optional dependencies not shipped to this platform.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const rows = [["Pacote do projeto","Dependência","Versão","Relação","Uso","Licença declarada"]];
for (const area of [".","newtab","sync","vpn"]) {
  const folder = path.join(root,area);
  const {packages} = JSON.parse(fs.readFileSync(path.join(folder,"package-lock.json")));
  const direct = {...packages[""].dependencies,...packages[""].devDependencies};
  for (const key of Object.keys(packages).sort()) {
    if (!key) continue;
    const name = key.split("node_modules/").pop();
    const item = packages[key];
    let license = item.license;
    // Optional on macOS, absent on Windows. Verified with npm view fsevents@2.3.2 license.
    if (name === "fsevents" && item.version === "2.3.2") license = "MIT";
    if (!license) {
      const file = path.join(folder,key,"package.json");
      if (fs.existsSync(file)) {
        const manifest = JSON.parse(fs.readFileSync(file));
        if (manifest.version !== item.version) throw Error("Outdated package "+key);
        license = manifest.license || manifest.licenses?.map(entry=>entry.type).join(" OR ");
      }
    }
    const role = key === "node_modules/@mdi/font" ? "Fonte" : item.dev ? "Compilação e testes" : "Produção";
    rows.push([area, name, item.version, direct[name] && key==="node_modules/"+name ? "Direta" : "Transitiva",
      role, license?.type || license || "Ausente no lockfile e na instalação local"]);
  }
}
fs.writeFileSync(path.join(root,"docs/dependencias.tsv"),rows.map(values=>values.join("\t")).join("\n")+"\n");
console.log(rows.length-1,"locked packages");
