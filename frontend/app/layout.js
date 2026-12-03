import "./globals.css";

export const metadata = {
  title: "WiseNet AI | Observabilidade e Diagnóstico Cisco IOS",
  description:
    "Copiloto de observabilidade e diagnóstico de switches Cisco IOS com ML do PI III, RAG, Tool Calling e Zabbix.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
