/** @type {import('jest').Config} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  // pnpm nests packages under node_modules/.pnpm/<id>/node_modules/<name>.
  transformIgnorePatterns: ["/node_modules/(?!(\\.pnpm|effect|@standard-schema)/)"],
  transform: {
    "^.+\\.js$": "<rootDir>/jest-esm.cjs",
    "^.+\\.tsx?$": [
      "ts-jest",
      {
        tsconfig: {
          types: ["node", "jest"],
        },
      },
    ],
  },
  roots: ["<rootDir>/src"],
  testMatch: ["**/*.test.ts"],
  testPathIgnorePatterns: ["/node_modules/", "server.api-contract.test.ts"],
  moduleNameMapper: {
    "^@tcg/api-types$": "<rootDir>/../../packages/api-types/dist/index.js",
    "^@tcg/api-types/(.*)$": "<rootDir>/../../packages/api-types/dist/$1",
  },
  collectCoverageFrom: ["src/**/*.ts", "!src/**/*.d.ts"],
  coverageDirectory: "coverage"
};
