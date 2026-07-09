/**
 * Local type shim for the `csv-writer` package.
 *
 * The upstream package points its "types" field directly at a raw
 * `.ts` source file (not a `.d.ts`), so with `exactOptionalPropertyTypes`
 * enabled, TypeScript type-checks that source as part of our program and
 * reports internal inconsistencies we can't fix upstream. This shim is
 * mapped via the `paths` entry in tsconfig.json so imports of
 * `'csv-writer'` resolve here instead of into node_modules.
 */
declare module 'csv-writer' {
  export type ObjectHeaderItem = { id: string; title: string };
  export type ObjectStringifierHeader = ObjectHeaderItem[] | string[];

  export interface CsvStringifier<T> {
    getHeaderString(): string | null;
    stringifyRecords(records: Iterable<T>): string;
  }

  export interface ArrayCsvStringifierParams {
    header?: string[];
    fieldDelimiter?: string;
    recordDelimiter?: string;
    alwaysQuote?: boolean;
  }

  export interface ObjectCsvStringifierParams {
    header: ObjectStringifierHeader;
    fieldDelimiter?: string;
    recordDelimiter?: string;
    headerIdDelimiter?: string;
    alwaysQuote?: boolean;
  }

  export interface ArrayCsvWriterParams extends ArrayCsvStringifierParams {
    path: string;
    encoding?: string;
    append?: boolean;
  }

  export interface ObjectCsvWriterParams extends ObjectCsvStringifierParams {
    path: string;
    encoding?: string;
    append?: boolean;
  }

  export interface CsvWriter<T> {
    writeRecords(records: T[]): Promise<void>;
  }

  export function createArrayCsvStringifier(params: ArrayCsvStringifierParams): CsvStringifier<unknown[]>;
  export function createObjectCsvStringifier(
    params: ObjectCsvStringifierParams
  ): CsvStringifier<Record<string, unknown>>;
  export function createArrayCsvWriter(params: ArrayCsvWriterParams): CsvWriter<unknown[]>;
  export function createObjectCsvWriter(params: ObjectCsvWriterParams): CsvWriter<Record<string, unknown>>;
}
