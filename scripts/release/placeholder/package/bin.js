#!/usr/bin/env node
// This package only holds the name. It installs nothing and runs nothing but this message.
console.error(
  [
    "This is the placeholder package \"bizsnap\": the BizSnap command-line tool is @bizsnap/cli.",
    "",
    "  npx @bizsnap/cli new <template> <dir>",
    "",
    "In an app made with bizsnap new, @bizsnap/cli is a devDependency: run npm install first, then npx bizsnap.",
  ].join("\n"),
);
process.exit(1);
