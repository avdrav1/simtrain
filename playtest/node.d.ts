// The few Node APIs the playtest runner uses, so typechecking needs no @types/node.
declare module "node:child_process" {
  export function execSync(command: string): { toString(): string };
}
declare module "node:fs" {
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void;
  export function writeFileSync(path: string, data: string): void;
}
declare module "node:path" {
  export function dirname(path: string): string;
}
declare const process: { env: Record<string, string | undefined> };
