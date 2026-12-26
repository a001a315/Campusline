import core from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";
export default [
  ...core,
  ...ts,
  {
    rules: {
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/refs": "off",
      "react-hooks/purity": "off",
      "react-hooks/incompatible-library": "off",
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
];
