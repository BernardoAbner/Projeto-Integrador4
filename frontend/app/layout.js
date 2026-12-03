import "./globals.css";

export const metadata = {
  title: "WiseNet AI | Enterprise Network Observability · Cisco IOS & Zabbix",
  description:
    "Plataforma corporativa de observabilidade e diagnóstico assistido para switches Cisco IOS com ML do PI III, RAG, Tool Calling e Zabbix.",
};

const THEME_INIT_SCRIPT = `
(function() {
  try {
    var t = localStorage.getItem("wisenet_theme");
    if (t !== "light" && t !== "dark") t = "dark";
    document.documentElement.dataset.theme = t;
  } catch (e) {}
})();
`;

export default function RootLayout({ children }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
