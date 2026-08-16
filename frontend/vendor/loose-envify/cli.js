#!/usr/bin/env node
"use strict";

let source = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { source += chunk; });
process.stdin.on("end", () => process.stdout.write(require("./index.js")()(source)));
