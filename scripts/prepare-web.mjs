import { copyFileSync, mkdirSync } from "node:fs";
mkdirSync("web/public", { recursive: true });
copyFileSync("docs/DEPLOYMENT.md", "web/public/deployment-guide.md");
copyFileSync("docs/IMPLEMENTATION.md", "web/public/IMPLEMENTATION.md");
copyFileSync("docs/PROTOCOL.md", "web/public/PROTOCOL.md");
