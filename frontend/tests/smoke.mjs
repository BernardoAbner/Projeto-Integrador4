// Smoke test de interface (Playwright) — funciona em Windows, Linux e macOS.
// Uso: com o front rodando em :3000 (npm run dev), execute `npm run test:smoke`.
// Requer Playwright instalado (npx playwright install chromium) ou PLAYWRIGHT_MODULE apontando ao módulo.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const moduleSpec = process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href
  : "playwright";
const { chromium } = await import(moduleSpec);

// Pasta temporária do sistema operacional (C:\Users\...\AppData\Local\Temp no Windows, /tmp no Linux).
const outputDir = join(tmpdir(), "wisenet-smoke");
mkdirSync(outputDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const runtimeErrors = [];
  page.on("pageerror", (error) => runtimeErrors.push(error.message));

  const scenarios = [
    ["link_flapping", "Queda intermitente de link"], ["crc_errors", "Erros CRC"],
    ["bandwidth_saturation", "Saturação de banda"], ["broadcast_storm", "Broadcast storm"],
  ].map(([id, name]) => ({ id, name, description: `Cenário de teste: ${name}.` }));
  let mode = "success";

  // Rotas auxiliares carregadas na abertura da página.
  await page.route("**/api/scenarios**", (route) => route.fulfill({ json: scenarios }));
  await page.route("**/api/bi**", (route) => route.fulfill({ json: { kpis: { critical_count: 0 } } }));
  await page.route("**/api/llm/providers", (route) =>
    route.fulfill({ json: { server_default_configured: true, providers: [] } }));
  await page.route("**/api/rules", (route) => route.fulfill({ json: {
    settings: { enabled: true, flapping_threshold: 3, window_minutes: 1440, critical_min_flaps: 1 },
  } }));

  await page.route("**/api/diagnose/cisco", async (route) => {
    // Uma pausa curta permite verificar o estado de carregamento real do componente.
    await new Promise((resolve) => setTimeout(resolve, 250));
    if (mode === "error") return route.fulfill({ status: 429, json: { error: "llm_rate_limited", fields: {} } });
    const id = route.request().postDataJSON().scenario_id;
    assert(scenarios.some((scenario) => scenario.id === id));
    return route.fulfill({ json: {
      metrics: Array.from({ length: 60 }, (_, t) => ({ t, in_mbps: t > 20 && t < 35 ? 970 : 120 + t % 7, out_mbps: 98, in_errors: t > 20 ? 80 : 0, out_discards: 0, broadcast_pps: 40, oper_status: t === 24 ? "down" : "up" })),
      anomaly: { detected: mode !== "normal", score: .87, points: [21, 22, 23, 24, 25], source: "fallback" },
      diagnosis: mode === "normal" ? null : {
        summary: mode === "refusal" ? "Não há contexto documental suficiente." : `Diagnóstico do cenário ${id}.`,
        probable_cause: "Falha física ou saturação, a confirmar na interface.",
        steps: mode === "refusal" ? [] : ["Confira os contadores da interface.", "Inspecione o enlace."],
        powershell: mode === "refusal" ? "" : "Get-NetAdapter\nGet-NetAdapterStatistics",
        sources: mode === "refusal" ? [] : [{ id: "rfc3635-3", doc: "RFC 3635", section: "Contadores Ethernet", excerpt: "Trecho documental de teste." }],
        refused: mode === "refusal",
      },
      cisco_commands: mode === "success" ? ["show interfaces GigabitEthernet1/0/1"] : [],
      ml_details: { predicted_class: null, rule_alerts: [] },
      transparency: { model: "teste", total_tokens: 10, latency_ms: 5, anonymized_counts: {}, source_scores: {} },
    } });
  });

  await page.goto(process.env.FRONTEND_URL || "http://localhost:3000");
  const select = page.getByLabel("Incidente / Dataset SNMP");
  await select.selectOption("link_flapping");
  await select.focus();
  await page.keyboard.press("Tab");
  assert.equal(await page.locator("button.primary").evaluate((element) => element === document.activeElement), true);

  for (const scenario of scenarios) {
    await select.selectOption(scenario.id);
    await page.getByRole("button", { name: "Executar diagnóstico" }).click();
    await page.getByRole("button", { name: "Analisando telemetria…" }).waitFor();
    await page.getByText(`Diagnóstico do cenário ${scenario.id}.`, { exact: true }).waitFor();
    // Cada ponto anômalo é desenhado com 2 círculos (halo + ponto).
    assert.equal(await page.locator(".chart circle").count(), 10);
    await page.getByText("Fallback Não Supervisionado (Isolation Forest)", { exact: true }).waitFor();
    await page.getByText("Revisão humana obrigatória", { exact: true }).waitFor();
  }

  await page.locator(".sources summary").first().click();
  await page.getByText("Trecho documental de teste.").waitFor();
  await page.screenshot({ path: join(outputDir, "wisenet-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: join(outputDir, "wisenet-390.png"), fullPage: true });

  mode = "error";
  await page.getByRole("button", { name: "Executar diagnóstico" }).click();
  await page.getByRole("alert").getByText(/limite de requisições do provedor de IA/).waitFor();

  mode = "refusal";
  await page.getByRole("button", { name: "Executar diagnóstico" }).click();
  await page.getByRole("heading", { name: "Base documental insuficiente para conclusão segura" }).waitFor();
  assert.equal(await page.locator("pre").count(), 0);

  mode = "normal";
  await page.getByRole("button", { name: "Executar diagnóstico" }).click();
  await page.getByText("Nenhuma anomalia detectada na janela analisada.", { exact: false }).waitFor();
  assert.equal(await page.locator("pre").count(), 0);

  assert.deepEqual(runtimeErrors, []);
  console.log(`PASS: 4 cenários, teclado, SVG, fontes, loading, erro 429, recusa e sem anomalia. Capturas em ${outputDir}`);
} finally {
  await browser.close();
}
