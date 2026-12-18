import fs from "fs";
let content = fs.readFileSync("C:/Users/Lenovo/Desktop/CAELUS-main/scripts/sea-twin-batch.ts", "utf8");
if (!content.endsWith("\n")) {
  content += "\n";
  fs.writeFileSync("C:/Users/Lenovo/Desktop/CAELUS-main/scripts/sea-twin-batch.ts", content, "utf8");
  console.log("Added trailing newline");
} else {
  console.log("Already has trailing newline");
}