export const useWasm = import.meta.env?.VITE_BROWSER_AWS === "wasm";
export const browserEngine = useWasm ? "AWS Emulator WASM" : "Moto";
