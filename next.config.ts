import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },

  // Sequelize/pg usan require() dinámico según el dialecto configurado;
  // si el bundler los empaqueta pierden esa resolución en runtime
  // ("Please install pg package manually"). Los mantenemos como
  // dependencias externas para que se resuelvan normalmente desde
  // node_modules en el entorno serverless.
  // pdfkit resuelve sus fuentes estándar (Helvetica, etc.) con require()
  // dinámico sobre su propia carpeta "standard-fonts"; si el bundler lo
  // empaqueta, esa carpeta deja de existir en el runtime y pdfkit lanza
  // "Cannot load the standard font ... which is not available once pdfkit
  // is bundled into another file" (500 al exportar el PDF de cierre de caja).
  serverExternalPackages: ["sequelize", "pg", "pg-hstore", "pdfkit"],
};

export default nextConfig;
