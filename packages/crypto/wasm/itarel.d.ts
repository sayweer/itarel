/* tslint:disable */
/* eslint-disable */

export class Content {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly data: Uint8Array;
    readonly kind: number;
    readonly mime: string;
    readonly name: string;
}

export class Encrypted {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    readonly header: Uint8Array;
    readonly sealed: Uint8Array;
}

export class HeaderInfo {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Bitişik 32 baytlık key_id'ler, başlıktaki sırayla.
     */
    readonly keyIds: Uint8Array;
    readonly threshold: number;
}

/**
 * Kilidi açılmış kutu.
 */
export class OpenBox {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Bir parçayı çözer; `context` kilitlenirken verilenle aynı olmalıdır.
     */
    openItem(item: Uint8Array | number[], context: Uint8Array | number[]): Content;
}

/**
 * Tek kullanımlık oturum anahtarı.
 */
export class Session {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Tek bir sunucu yanıtını doğrular: `e(usk, g2) == e(H(id), mpk)`. Bozuk pay veren
     * sunucu elenip diğerleri denenebilsin diye çözmeden önce ayrı ayrı çağrılır.
     */
    checkShare(network_passphrase: string, engine_id: Uint8Array | number[], policy_id: Uint8Array | number[], mpk: Uint8Array | number[], c1: Uint8Array | number[], c2: Uint8Array | number[]): boolean;
    /**
     * Sunucu yanıtlarıyla içeriği çözer. `indices[i]` payın başlıktaki konumu;
     * `mpks`, `c1s`, `c2s` aynı sırayla bitişik.
     */
    decrypt(network_passphrase: string, engine_id: Uint8Array | number[], policy_id: Uint8Array | number[], header: Uint8Array | number[], sealed: Uint8Array | number[], indices: Uint8Array | number[], mpks: Uint8Array | number[], c1s: Uint8Array | number[], c2s: Uint8Array | number[]): Content;
    static fromBytes(b: Uint8Array | number[]): Session;
    constructor();
    publicKey(): Uint8Array;
    toBytes(): Uint8Array;
    /**
     * Sunucu yanıtlarıyla kutunun kilidini açar; dönen nesne parçaları tek tek çözer.
     * `header` kutu politikasının zincirdeki başlığıdır.
     */
    unlockBox(network_passphrase: string, engine_id: Uint8Array | number[], policy_id: Uint8Array | number[], header: Uint8Array | number[], indices: Uint8Array | number[], mpks: Uint8Array | number[], c1s: Uint8Array | number[], c2s: Uint8Array | number[]): OpenBox;
}

/**
 * Kutu politikasının başlığı: komitenin anahtar kimlikleri ve eşiği.
 */
export function committeeHeader(mpks: Uint8Array | number[], threshold: number): Uint8Array;

/**
 * İçeriği şifreler. `kind`: 0 metin, 1 dosya.
 */
export function encrypt(network_passphrase: string, engine_id: Uint8Array | number[], policy_id: Uint8Array | number[], mpks: Uint8Array | number[], threshold: number, kind: number, name: string, mime: string, data: Uint8Array | number[]): Encrypted;

/**
 * İçerikli politikanın ya da kutunun başlığındaki komite.
 */
export function headerInfo(header: Uint8Array | number[]): HeaderInfo;

export function keyId(mpk: Uint8Array | number[]): Uint8Array;

/**
 * Kutuya bir parça kilitler. `context` parçayı sahibine bağlar (ör. oy verenin adresi).
 */
export function sealItem(network_passphrase: string, engine_id: Uint8Array | number[], policy_id: Uint8Array | number[], mpks: Uint8Array | number[], threshold: number, kind: number, name: string, mime: string, data: Uint8Array | number[], context: Uint8Array | number[]): Uint8Array;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_content_free: (a: number, b: number) => void;
    readonly __wbg_encrypted_free: (a: number, b: number) => void;
    readonly __wbg_headerinfo_free: (a: number, b: number) => void;
    readonly __wbg_openbox_free: (a: number, b: number) => void;
    readonly __wbg_session_free: (a: number, b: number) => void;
    readonly committeeHeader: (a: number, b: number, c: number) => [number, number, number, number];
    readonly content_data: (a: number) => [number, number];
    readonly content_kind: (a: number) => number;
    readonly content_mime: (a: number) => [number, number];
    readonly content_name: (a: number) => [number, number];
    readonly encrypt: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number, o: number, p: number) => [number, number, number];
    readonly encrypted_header: (a: number) => [number, number];
    readonly encrypted_sealed: (a: number) => [number, number];
    readonly headerInfo: (a: number, b: number) => [number, number, number];
    readonly headerinfo_keyIds: (a: number) => [number, number];
    readonly headerinfo_threshold: (a: number) => number;
    readonly keyId: (a: number, b: number) => [number, number, number, number];
    readonly openbox_openItem: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly sealItem: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number, o: number, p: number, q: number, r: number) => [number, number, number, number];
    readonly session_checkShare: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number) => [number, number, number];
    readonly session_decrypt: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number, o: number, p: number, q: number, r: number, s: number) => [number, number, number];
    readonly session_fromBytes: (a: number, b: number) => [number, number, number];
    readonly session_new: () => number;
    readonly session_publicKey: (a: number) => [number, number];
    readonly session_toBytes: (a: number) => [number, number];
    readonly session_unlockBox: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number, o: number, p: number, q: number) => [number, number, number];
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
