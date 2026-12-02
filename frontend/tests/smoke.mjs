// Executar com o front em :3000 e Playwright instalado (ou PLAYWRIGHT_MODULE apontando ao módulo).
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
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
  await page.route("**/api/scenarios", (route) => route.fulfill({ json: scenarios }));
  await page.route("**/api/diagnose", async (route) => {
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
    } });
  });
  await page.goto(process.env.FRONTEND_URL || "http://localhost:3000");
  await page.getByLabel("Falha emulada").selectOption("link_flapping");
  await page.getByLabel("Falha emulada").focus();
  await page.keyboard.press("Tab");
  assert.equal(await page.locator(".primary").evaluate((element) => element === document.activeElement), true);
  for (const scenario of scenarios) {
    await page.getByLabel("Falha emulada").selectOption(scenario.id);
    await page.getByRole("button", { name: "Gerar diagnóstico" }).click();
    await page.getByRole("button", { name: "Analisando telemetria…" }).waitFor();
    await page.getByText(`Diagnóstico do cenário ${scenario.id}.`, { exact: true }).waitFor();
    assert.equal(await page.locator(".chart circle").count(), 5);
    await page.getByText("Fallback emulado (Isolation Forest)", { exact: true }).waitFor();
    await page.getByText("Revise antes de executar", { exact: true }).waitFor();
  }
  await page.locator("summary").click();
  await page.getByText("Trecho documental de teste.").waitFor();
  await page.screenshot({ path: "/tmp/infra-rede-fe-desktop.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "/tmp/infra-rede-fe-390.png", fullPage: true });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "Sem overflow horizontal a 390px");
  mode = "error";
  await page.getByRole("button", { name: "Gerar diagnóstico" }).click();
  await page.getByRole("alert").getByText(/limite de uso do Groq/).waitFor();
  mode = "refusal";
  await page.getByRole("button", { name: "Gerar diagnóstico" }).click();
  await page.getByRole("heading", { name: "Base insuficiente para concluir" }).waitFor();
  assert.equal(await page.locator("pre").count(), 0);
  mode = "normal";
  await page.getByRole("button", { name: "Gerar diagnóstico" }).click();
  await page.getByText("Nenhuma anomalia detectada. A consulta à IA não foi necessária.").waitFor();
  assert.equal(await page.locator("pre").count(), 0);
  assert.deepEqual(runtimeErrors, []);
  console.log("PASS: 4 cenários, teclado, SVG, fontes, loading, erro 429, recusa, sem anomalia e largura 390px.");
} finally {
  await browser.close();
}
