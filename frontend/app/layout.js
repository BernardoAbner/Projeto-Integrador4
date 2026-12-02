import "./globals.css";

export const metadata = {
  title: "Rede Clara | Diagnóstico de redes",
  description: "Assistente de diagnóstico de redes com telemetria emulada e fontes documentais.",
};

export default function RootLayout({ children }) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
