/**
 * Globales nativos disponibles en el runtime QuickJS de Minecraft Bedrock Script API,
 * evitando habilitar `dom` o `@types/node` que expondrían APIs inexistentes en Bedrock.
 */
declare const console: {
  log(...data: unknown[]): void;
  info(...data: unknown[]): void;
  warn(...data: unknown[]): void;
  error(...data: unknown[]): void;
};
