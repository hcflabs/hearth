declare module "archiver" {
  import { Transform } from "node:stream";

  export interface AppendOptions {
    name?: string;
  }

  export class ZipArchive extends Transform {
    constructor(options?: Record<string, unknown>);
    append(source: Buffer | string | NodeJS.ReadableStream, options?: AppendOptions): this;
    finalize(): Promise<void>;
  }
}
