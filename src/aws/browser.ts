import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright";
import { existsSync } from "node:fs";
import { config } from "../config.js";
import { logger } from "../logger.js";
import type { BranchResult } from "../types.js";

const FEEDBACK_MODAL_SELECTORS = [
  "div[role='dialog'] button:has-text('Cancel')",
  "[class*='modal-footer'] button:has-text('Cancel')",
  "div[aria-modal='true'] button:has-text('Cancel')",
  "button[aria-label='Close feedback dialog']",
  "div[role='dialog'] button[aria-label='Close']",
];

const SAFE_POPUP_SELECTORS = [
  "#awsccc-cb-btn-accept",
  "button[data-id='awsccc-accept-btn']",
  "button[data-testid='whats-new-close']",
  "[id*='notification'] button[aria-label='Close']",
];

/** Script inyectado para auto-cerrar el modal de Feedback de AWS */
const AUTO_DISMISS_SCRIPT = `
  const observer = new MutationObserver(() => {
    const allElements = document.querySelectorAll('*');
    for (const el of allElements) {
      if (el.textContent?.trim() === 'Feedback for AWS Sign-in') {
        const buttons = document.querySelectorAll('button');
        for (const btn of buttons) {
          if (btn.textContent?.trim() === 'Cancel' && btn.offsetParent !== null) {
            const rect = btn.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) { btn.click(); return; }
          }
        }
        const closeBtn = document.querySelector('[aria-label="Close"], [aria-label="close"]');
        if (closeBtn instanceof HTMLElement) closeBtn.click();
        break;
      }
    }
  });
  if (document.body) observer.observe(document.body, { childList: true, subtree: true });
`;

export class AWSBrowser {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;

  // ── Lifecycle ──────────────────────────────────────────────

  async start(): Promise<void> {
    this.browser = await chromium.launch({
      headless: config.headless,
      slowMo: 50,
    });

    this.context = existsSync(config.sessionFile)
      ? await this.browser.newContext({ storageState: config.sessionFile })
      : await this.browser.newContext();

    this.page = await this.context.newPage();
    await this.page.addInitScript(AUTO_DISMISS_SCRIPT);
  }

  async ensureStarted(): Promise<void> {
    if (this.browser && this.page) return;
    logger.info("🌐 Iniciando browser...");
    await this.start();
    logger.info("🌐 Browser iniciado ✅");
  }

  async close(): Promise<void> {
    await this.browser?.close();
    this.browser = null;
    this.context = null;
    this.page = null;
  }

  private get pg(): Page {
    if (!this.page) throw new Error("Browser not started. Call start() first.");
    return this.page;
  }

  // ── Popups & Modals ────────────────────────────────────────

  private async dismissFeedbackModal(): Promise<void> {
    try {
      const title = this.pg.locator("text='Feedback for AWS Sign-in'");
      if (!(await title.isVisible({ timeout: 1_000 }))) return;

      logger.info("[AWS] Modal Feedback detectado, cerrando...");
      for (const sel of FEEDBACK_MODAL_SELECTORS) {
        try {
          const btn = this.pg.locator(sel).first();
          if (await btn.isVisible({ timeout: 1_000 })) {
            await btn.click();
            await this.sleep(500);
            return;
          }
        } catch { /* next selector */ }
      }
      await this.pg.keyboard.press("Escape");
      await this.sleep(500);
    } catch { /* no modal */ }
  }

  private async skipExpiringPassword(): Promise<void> {
    try {
      const skipSelectors = [
        "a:has-text('Skip and continue to sign in')",
        "a:has-text('Skip')",
        "button:has-text('Skip')",
      ];
      for (const sel of skipSelectors) {
        try {
          const link = this.pg.locator(sel).first();
          if (await link.isVisible({ timeout: 3_000 })) {
            await link.click();
            logger.info("[AWS] 🔑 Pantalla 'Handle expiring password' saltada");
            await this.pg.waitForLoadState("domcontentloaded", { timeout: 10_000 });
            await this.sleep(2_000);
            return;
          }
        } catch { /* next selector */ }
      }
    } catch { /* no expiring password screen */ }
  }

  private async dismissCookieModal(): Promise<void> {
    try {
      const cookieSelectors = [
        "#awsccc-cb-btn-accept",
        "button[data-id='awsccc-cb-btn-accept']",
        "#awsccc-cb-content button:has-text('Accept')",
        "[id*='awsccc'] button:has-text('Accept')",
        "div[class*='cookie'] button:has-text('Accept')",
      ];
      for (const sel of cookieSelectors) {
        try {
          const btn = this.pg.locator(sel).first();
          if (await btn.isVisible({ timeout: 1_000 })) {
            await btn.click();
            logger.info("[AWS] 🍪 Modal de cookies aceptado");
            await this.sleep(500);
            return;
          }
        } catch { /* next selector */ }
      }
    } catch { /* no cookie modal */ }
  }

  private async dismissPopups(): Promise<void> {
    await this.dismissFeedbackModal();
    await this.dismissCookieModal();
    for (const sel of SAFE_POPUP_SELECTORS) {
      try {
        const btn = this.pg.locator(sel).first();
        if (await btn.isVisible({ timeout: 500 })) {
          await btn.click();
          await this.sleep(300);
        }
      } catch { /* ignore */ }
    }
  }

  // ── Session ────────────────────────────────────────────────

  private async saveSession(): Promise<void> {
    await this.context?.storageState({ path: config.sessionFile });
  }

  private async isLoggedIn(): Promise<boolean> {
    try {
      await this.pg.goto("https://console.aws.amazon.com/console/home", {
        waitUntil: "networkidle",
        timeout: 15_000,
      });
      return !this.pg.url().includes("signin");
    } catch {
      return false;
    }
  }

  // ── Login ──────────────────────────────────────────────────

  async login(): Promise<boolean> {
    const { loginUrl, accountId, username, password } = config.aws;
    logger.info(`[AWS] Navegando a login: ${loginUrl}`);
    await this.pg.goto(loginUrl, { waitUntil: "domcontentloaded" });
    await this.sleep(1_000);
    await this.dismissPopups();

    // Account ID (si lo pide)
    try {
      const accountField = this.pg.locator("#account");
      if (await accountField.isVisible({ timeout: 3_000 })) {
        await accountField.fill(accountId);
        await this.dismissPopups();
        await this.pg.click("#next_button, [type='submit']");
        await this.pg.waitForLoadState("domcontentloaded");
        await this.sleep(1_000);
        await this.dismissPopups();
      }
    } catch { /* no account field */ }

    // Username
    try {
      await this.dismissPopups();
      const userField = this.pg
        .locator("#username, #resolving_input, input[name='username']")
        .first();
      await userField.waitFor({ timeout: 5_000 });
      await userField.fill(username);
      logger.info("[AWS] Usuario llenado ✅");
    } catch (e) {
      logger.error(`[AWS] Error llenando usuario: ${e}`);
      return false;
    }

    // Password + Sign In
    try {
      await this.dismissPopups();
      const passField = this.pg
        .locator("#password, input[name='password'], input[type='password']")
        .first();
      await passField.waitFor({ timeout: 5_000 });
      await passField.fill(password);
      logger.info("[AWS] Contraseña llenada, haciendo Sign In...");
      await this.dismissFeedbackModal();

      const signinBtn = this.pg.locator("#signin_button");
      if (await signinBtn.isVisible({ timeout: 2_000 })) {
        await signinBtn.click();
      } else {
        await this.pg
          .locator("form")
          .evaluate((form: HTMLFormElement) => form.submit());
      }
      await this.pg.waitForLoadState("domcontentloaded");
      await this.sleep(2_000);
      await this.dismissFeedbackModal();
    } catch (e) {
      logger.error(`[AWS] Error llenando contraseña: ${e}`);
      return false;
    }

    // MFA (manual)
    await this.waitForManualMfa();
    await this.skipExpiringPassword();
    await this.dismissPopups();
    await this.sleep(1_000);

    const url = this.pg.url();
    logger.info(`[AWS] URL post-login: ${url}`);

    if (url.includes("console.aws.amazon.com") || url.includes("console.aws")) {
      await this.saveSession();
      await this.dismissCookieModal();
      logger.info("[AWS] ✅ Login exitoso");
      return true;
    }
    if (url.includes("signin.aws.amazon.com")) {
      logger.error("[AWS] ❌ Login falló — sigue en página de login");
      return false;
    }
    logger.warn(`[AWS] URL inesperada post-login: ${url} — asumiendo éxito`);
    await this.saveSession();
    await this.dismissCookieModal();
    return true;
  }

  private async waitForManualMfa(): Promise<void> {
    try {
      await this.dismissPopups();
      const mfaField = this.pg
        .locator(
          [
            "#mfaCode",
            "input[name='mfaCode']",
            "input[placeholder*='MFA']",
            "input[placeholder*='code']",
            "input[autocomplete='one-time-code']",
          ].join(", "),
        )
        .first();

      if (!(await mfaField.isVisible({ timeout: 8_000 }))) return;

      logger.info("[AWS] 🔐 Pantalla MFA detectada — ingresa tu código en el browser");
      logger.info("[AWS] ⏳ Tienes 30 segundos...");

      for (let remaining = 30; remaining > 0; remaining--) {
        logger.info(`[AWS] ⏱ Esperando MFA... ${remaining}`);
        await this.sleep(1_000);

        const currentUrl = this.pg.url();
        if (
          currentUrl.includes("console.aws.amazon.com") ||
          !currentUrl.toLowerCase().includes("mfa")
        ) {
          if (!(await mfaField.isVisible({ timeout: 500 }))) {
            logger.info("[AWS] ✅ MFA ingresado — continuando");
            break;
          }
        }
      }

      await this.pg.waitForLoadState("domcontentloaded");
      await this.sleep(1_000);
      await this.dismissFeedbackModal();
    } catch (e) {
      logger.warn(`[AWS] MFA no requerido o ya pasó: ${e}`);
    }
  }

  // ── Role Switching ─────────────────────────────────────────

  async switchRole(roleUrl: string, roleName: string): Promise<boolean> {
    logger.info(`[AWS] Cambiando a rol: ${roleName}`);
    try {
      await this.navigateAndWait(roleUrl, { timeout: 30_000 });

      const submitBtn = this.pg
        .locator(
          [
            "#input_switchrole_button",
            "button[type='submit']",
            "input[type='submit']",
            "button:has-text('Switch Role')",
          ].join(", "),
        )
        .first();

      await submitBtn.waitFor({ timeout: 8_000 });
      await submitBtn.click();

      try {
        await this.pg.waitForLoadState("domcontentloaded", { timeout: 15_000 });
      } catch { /* timeout ok */ }
      await this.waitForAwsLoaders(15_000);
      await this.waitForDomStable();

      logger.info(`[AWS] Rol ${roleName} activado ✅`);
      return true;
    } catch (e) {
      logger.error(`[AWS] Error cambiando a rol ${roleName}: ${e}`);
      return false;
    }
  }

  // ── Create Branch ──────────────────────────────────────────

  async createBranch(repo: string): Promise<BranchResult> {
    const { name: branchName, from: branchFrom } = config.branch;
    const branchesUrl =
      `https://${config.region}.console.aws.amazon.com/codesuite/codecommit/repositories/${repo}/branches?region=${config.region}`;

    logger.info(`[Branch] 📦 Repo: ${repo}`);
    logger.info(`[Branch] Navegando a: ${branchesUrl}`);

    try {
      await this.navigateAndWait(branchesUrl, { timeout: 60_000 });

      // Verificar si el repo existe — si no existe, AWS redirige a una página genérica
      const currentUrl = this.pg.url();
      logger.info(`[Branch] URL actual: ${currentUrl}`);

      // Solo es not-found si AWS redirigió fuera de la página de branches del repo
      // (ej: a /browse, o a la página principal de CodeCommit)
      const isOnBranchesPage = currentUrl.includes(`/repositories/${repo}/`);
      if (!isOnBranchesPage) {
        // Confirmar con un heading visible que diga "Branches" — si no lo tiene, es not-found
        const hasBranchesHeading = await this.pg.evaluate((repoName) => {
          const headings = document.querySelectorAll("h1, h2, [class*='header'] span, [class*='title']");
          for (const h of Array.from(headings)) {
            const text = (h as HTMLElement).innerText?.trim() ?? "";
            if (text.includes(repoName)) return true;
          }
          return false;
        }, repo);

        if (!hasBranchesHeading) {
          logger.warn(`[Branch] ⚠️ Repo '${repo}' no encontrado — redirigido a: ${currentUrl}`);
          return { repo, success: false, error: "REPO_NOT_FOUND" };
        }
      }

      // Click en botón "Create branch"
      const createBtn = await this.waitForButton("Create branch", 30_000);
      if (!createBtn) {
        // Playwright fallback
        const btn = this.pg.locator("button:has-text('Create branch')").first();
        if (await btn.isVisible({ timeout: 5_000 })) {
          await btn.click();
        } else {
          throw new Error("Botón 'Create branch' no encontrado");
        }
      }

      await this.sleep(2_000);
      await this.waitForDomStable();

      // Llenar Branch name
      logger.info(`[Branch] Llenando nombre: ${branchName}`);
      const nameInput = this.pg.locator(
        "input[placeholder='Enter a branch name'], " +
        "div[role='dialog'] input[type='text']"
      ).first();
      await nameInput.waitFor({ state: "visible", timeout: 10_000 });
      await nameInput.click();
      await nameInput.fill(branchName);
      await this.sleep(500);

      // Seleccionar "Branch from" → abrir dropdown y seleccionar la rama
      logger.info(`[Branch] Seleccionando branch from: ${branchFrom}`);
      await this.selectBranchFrom(branchFrom);
      await this.sleep(1_000);

      // Click en botón "Create branch" del modal
      logger.info("[Branch] Confirmando creación...");
      const confirmClicked = await this.pg.evaluate(() => {
        const dialogs = document.querySelectorAll("div[role='dialog'], div[class*='modal']");
        for (const dialog of Array.from(dialogs)) {
          const buttons = dialog.querySelectorAll("button");
          for (const btn of Array.from(buttons)) {
            const text = (btn.innerText || btn.textContent || "").trim().toLowerCase();
            if (text === "create branch" && btn.offsetParent !== null && !btn.disabled) {
              btn.click();
              return true;
            }
          }
        }
        return false;
      });

      if (!confirmClicked) {
        // Fallback: buscar el botón primary dentro del dialog
        const confirmBtn = this.pg.locator(
          "div[role='dialog'] button:has-text('Create branch'), " +
          "footer button:has-text('Create branch'), " +
          "button.awsui-button-variant-primary:has-text('Create')"
        ).first();
        if (await confirmBtn.isVisible({ timeout: 5_000 })) {
          await confirmBtn.click();
        } else {
          throw new Error("Botón confirmar 'Create branch' no encontrado en modal");
        }
      }

      await this.sleep(3_000);
      await this.waitForAwsLoaders(15_000);
      await this.waitForDomStable();

      logger.info(`[Branch] ✅ Rama '${branchName}' creada en repo '${repo}'`);
      return { repo, success: true };
    } catch (e) {
      const errorMsg = String(e);
      logger.error(`[Branch] ❌ Error creando rama en '${repo}': ${errorMsg}`);
      try {
        await this.pg.screenshot({ path: `error_branch_${repo}.png` });
      } catch { /* ignore */ }
      return { repo, success: false, error: errorMsg };
    }
  }

  private async selectBranchFrom(branchName: string): Promise<void> {
    logger.info(`[Branch] Seleccionando branch from: '${branchName}'`);

    // Paso 1: Abrir el dropdown — buscar el combobox DENTRO del dialog "Create branch"
    // IMPORTANTE: Hay múltiples div[role='dialog'] en la página (cookies, modales ocultos, etc.)
    // El correcto es el que tiene el nombre "Create branch"
    logger.info("[Branch] Abriendo dropdown...");
    const dialog = this.pg.getByRole("dialog", { name: "Create branch" });
    await dialog.waitFor({ state: "visible", timeout: 10_000 });
    logger.info("[Branch] Dialog 'Create branch' visible");

    // Buscar el combobox dentro del dialog
    const combobox = dialog.locator("button[role='combobox']").first();
    const comboboxFound = await combobox.isVisible({ timeout: 3_000 }).catch(() => false);

    if (comboboxFound) {
      logger.info("[Branch] Combobox encontrado dentro del dialog, haciendo click...");
      await combobox.click();
    } else {
      // Fallback: buscar por clase button-trigger dentro del dialog
      logger.info("[Branch] Combobox no encontrado por role, buscando por clase...");
      const trigger = dialog.locator("button[class*='button-trigger'], button[class*='has-caret']").first();
      const triggerFound = await trigger.isVisible({ timeout: 3_000 }).catch(() => false);
      if (triggerFound) {
        await trigger.click();
        logger.info("[Branch] Click en trigger por clase");
      } else {
        // JS fallback: buscar dentro del dialog de Create branch
        logger.info("[Branch] Buscando trigger via JS dentro del dialog...");
        await this.pg.evaluate(() => {
          // Buscar el dialog que contiene "Create branch" en su header
          const dialogs = document.querySelectorAll("div[role='dialog']");
          let targetDialog: Element | null = null;
          for (const dlg of Array.from(dialogs)) {
            const header = dlg.querySelector("[class*='header']");
            if (header?.textContent?.includes("Create branch")) {
              targetDialog = dlg;
              break;
            }
          }
          if (!targetDialog) {
            // Fallback: buscar el dialog con data-analytics-funnel-step
            targetDialog = document.querySelector("div[role='dialog'][data-analytics-funnel-step]");
          }
          if (!targetDialog) return;
          const btn = targetDialog.querySelector(
            "button[role='combobox'], button[class*='button-trigger'], button[class*='has-caret']"
          ) as HTMLElement | null;
          if (btn) btn.click();
        });
        logger.info("[Branch] Click via JS ejecutado");
      }
    }

    await this.sleep(3_000);

    // Verificar si el listbox se abrió
    let listboxExists = await this.pg.evaluate(() => {
      return document.querySelector("[role='listbox']") !== null;
    });

    if (!listboxExists) {
      logger.info("[Branch] Listbox no encontrado, reintentando...");
      // Reintentar via JS buscando en el dialog correcto
      await this.pg.evaluate(() => {
        const dialogs = document.querySelectorAll("div[role='dialog']");
        let targetDialog: Element | null = null;
        for (const dlg of Array.from(dialogs)) {
          const header = dlg.querySelector("[class*='header']");
          if (header?.textContent?.includes("Create branch")) {
            targetDialog = dlg;
            break;
          }
        }
        if (!targetDialog) {
          targetDialog = document.querySelector("div[role='dialog'][data-analytics-funnel-step]");
        }
        if (!targetDialog) return;
        const btn = targetDialog.querySelector(
          "button[role='combobox'], button[class*='button-trigger'], button[class*='has-caret']"
        ) as HTMLElement | null;
        if (btn) btn.click();
      });
      await this.sleep(3_000);
      listboxExists = await this.pg.evaluate(() => {
        return document.querySelector("[role='listbox']") !== null;
      });
    }

    // Diagnóstico
    const dropdownState = await this.pg.evaluate(() => {
      const lb = document.querySelector("[role='listbox']");
      const options = document.querySelectorAll("[role='option']");
      const visibleOptions: string[] = [];
      for (const opt of Array.from(options)) {
        const el = opt as HTMLElement;
        visibleOptions.push(el.innerText?.trim().replace(/\n/g, " | ") ?? "(empty)");
      }
      return {
        listboxInDom: lb !== null,
        optionCount: options.length,
        options: visibleOptions,
      };
    });
    logger.info(`[Branch] Estado dropdown: ${JSON.stringify(dropdownState)}`);

    if (dropdownState.optionCount === 0) {
      logger.error("[Branch] ❌ No hay opciones en el dropdown");
      await this.pg.screenshot({ path: `error_no_options_${Date.now()}.png` });
      return;
    }

    // Paso 2: Seleccionar la opción
    let selected = false;

    // Estrategia 1: Click por coordenadas (más confiable con portales)
    logger.info("[Branch] Intentando selección por coordenadas...");
    const coords = await this.pg.evaluate((name) => {
      const nameLower = name.toLowerCase().trim();
      const options = document.querySelectorAll("[role='option']");
      for (const opt of Array.from(options)) {
        const el = opt as HTMLElement;
        const contentEl = el.querySelector("[class*='option-content']") as HTMLElement | null;
        const contentText = (contentEl?.innerText ?? "").trim().toLowerCase();
        if (contentText === nameLower) {
          const rect = el.getBoundingClientRect();
          return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2), text: contentText };
        }
        const fullText = el.innerText?.trim().toLowerCase() ?? "";
        if (fullText === nameLower || fullText.startsWith(nameLower + "\n") || fullText.startsWith(nameLower + " ")) {
          const rect = el.getBoundingClientRect();
          return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2), text: fullText.split("\n")[0] };
        }
      }
      return null;
    }, branchName);

    if (coords) {
      logger.info(`[Branch] Opción encontrada: "${coords.text}" en (${coords.x}, ${coords.y})`);
      await this.pg.mouse.click(coords.x, coords.y);
      await this.sleep(1_000);
      selected = true;
      logger.info("[Branch] ✅ Click por coordenadas ejecutado");
    }

    // Estrategia 2: Playwright click en opciones del listbox
    if (!selected) {
      logger.info("[Branch] Intentando Playwright click...");
      try {
        const options = await this.pg.locator("[role='listbox'] [role='option']").all();
        logger.info(`[Branch] Opciones en listbox: ${options.length}`);
        for (let i = 0; i < options.length; i++) {
          const text = await options[i].innerText().catch(() => "");
          const normalized = text.trim().toLowerCase();
          if (normalized === branchName.toLowerCase() ||
              normalized.startsWith(branchName.toLowerCase() + "\n")) {
            logger.info(`[Branch] Click en opción [${i}]: "${text.trim().split("\n")[0]}"`);
            await options[i].click({ force: true });
            selected = true;
            logger.info("[Branch] ✅ Playwright click ejecutado");
            break;
          }
        }
      } catch (e) {
        logger.warn(`[Branch] Playwright click falló: ${e}`);
      }
    }

    // Estrategia 3: dispatchEvent completo
    if (!selected) {
      logger.info("[Branch] Intentando dispatch de eventos...");
      selected = await this.pg.evaluate((name) => {
        const nameLower = name.toLowerCase().trim();
        const options = document.querySelectorAll("[role='option']");
        for (const opt of Array.from(options)) {
          const el = opt as HTMLElement;
          const contentEl = el.querySelector("[class*='option-content']") as HTMLElement | null;
          const text = (contentEl?.innerText ?? el.innerText ?? "").trim().toLowerCase();
          if (text === nameLower || text.startsWith(nameLower + "\n")) {
            const rect = el.getBoundingClientRect();
            const x = rect.x + rect.width / 2;
            const y = rect.y + rect.height / 2;
            const eventOpts = { bubbles: true, cancelable: true, clientX: x, clientY: y };
            el.dispatchEvent(new MouseEvent("mousedown", eventOpts));
            el.dispatchEvent(new MouseEvent("mouseup", eventOpts));
            el.dispatchEvent(new MouseEvent("click", eventOpts));
            return true;
          }
        }
        return false;
      }, branchName);

      if (selected) {
        await this.sleep(1_000);
        logger.info("[Branch] ✅ Dispatch de eventos ejecutado");
      }
    }

    // Estrategia 4: Teclado
    if (!selected) {
      logger.info("[Branch] Intentando selección por teclado...");
      await this.pg.keyboard.press("ArrowDown");
      await this.sleep(200);
      await this.pg.keyboard.press("ArrowDown");
      await this.sleep(200);
      await this.pg.keyboard.press("Enter");
      await this.sleep(1_000);
      selected = true;
      logger.info("[Branch] Teclado: ArrowDown x2 + Enter ejecutado");
    }

    // Verificar si el dropdown se cerró
    await this.sleep(500);
    const stillOpen = await this.pg.evaluate(() => {
      return document.querySelector("[role='listbox']") !== null;
    });
    if (stillOpen) {
      logger.warn("[Branch] ⚠️ Listbox sigue en DOM después de selección");
      await this.pg.screenshot({ path: `error_select_branch_${Date.now()}.png` });
    } else {
      logger.info("[Branch] ✅ Dropdown cerrado — selección confirmada");
    }
  }

  // ── Full Branch Creation Flow ──────────────────────────────

  async fullBranchFlow(
    repos: string[],
    onCompleted?: (repo: string) => void,
    onNotFound?: (repo: string) => void,
  ): Promise<BranchResult[]> {
    const results: BranchResult[] = [];

    try {
      await this.ensureStarted();

      // 1. Login
      if (!(await this.isLoggedIn())) {
        if (!(await this.login())) {
          throw new Error("No se pudo hacer login en AWS");
        }
      }
      logger.info("✅ Login en AWS");

      // 2. Switch a Manager
      if (!(await this.switchRole(config.roles.manager, "devops/Manager"))) {
        throw new Error("Falló switch a devops/Manager");
      }
      logger.info("✅ Rol devops/Manager activado");

      // 3. Crear rama en cada repo
      for (const repo of repos) {
        logger.info(`\n${"═".repeat(60)}`);
        logger.info(`📦 Procesando repo ${repos.indexOf(repo) + 1}/${repos.length}: ${repo}`);
        logger.info("═".repeat(60));

        const result = await this.createBranch(repo);
        results.push(result);

        if (result.success) {
          logger.info(`✅ ${repo} — rama creada`);
          onCompleted?.(repo);
        } else if (result.error === "REPO_NOT_FOUND") {
          logger.warn(`🔍 ${repo} — repositorio no encontrado`);
          onNotFound?.(repo);
        } else {
          logger.error(`❌ ${repo} — ${result.error}`);
        }
      }
    } catch (e) {
      logger.error(`Error en flujo: ${e}`);
    }

    return results;
  }

  // ── Navigation ───────────────────────────────────────────

  private async waitForButton(
    buttonText: string,
    timeout = 30_000,
  ): Promise<string | null> {
    const deadline = Date.now() + timeout;
    const textLower = buttonText.toLowerCase();

    logger.info(`[AWS] ⏳ Esperando botón '${buttonText}'...`);

    while (Date.now() < deadline) {
      const result = await this.pg.evaluate((textLower) => {
        const excludeAncestors = [
          "nav", "header", "[id*='nav']", "[id*='menu']",
          "[role='navigation']", "[role='menu']", "[role='menubar']",
          "[class*='navbar']", "[class*='header']", "[id*='awsc-']",
        ].join(", ");

        const buttons = Array.from(document.querySelectorAll("button"));
        for (const btn of buttons) {
          if (btn.closest(excludeAncestors)) continue;
          const text = (btn.innerText || btn.textContent || "").trim();
          const textLc = text.toLowerCase();
          if (textLc === textLower && btn.offsetParent !== null && !btn.disabled) {
            btn.scrollIntoView({ behavior: "instant", block: "center" });
            btn.click();
            return text;
          }
        }
        return null;
      }, textLower);

      if (result) return result;
      await this.sleep(2_000);
    }
    return null;
  }

  private async navigateAndWait(
    url: string,
    opts?: { timeout?: number },
  ): Promise<void> {
    const timeout = opts?.timeout ?? 60_000;
    logger.info(`[AWS] Navegando a: ${url}`);

    await this.pg.goto(url, { waitUntil: "domcontentloaded", timeout });
    await this.waitForAwsLoaders(timeout);
    await this.waitForDomStable();
    await this.dismissPopups();
    logger.info("[AWS] ✅ Página cargada completamente");
  }

  private async waitForAwsLoaders(timeout: number): Promise<void> {
    const loaderSelectors = [
      "[class*='loading']", "[class*='spinner']", "[class*='Spinner']",
      "awsui-spinner", "[data-testid='loading']", ".awsui-spinner",
      "[class*='awsui'][class*='loading']",
    ];
    const deadline = Date.now() + timeout;

    for (const sel of loaderSelectors) {
      while (Date.now() < deadline) {
        try {
          const visible = await this.pg.locator(sel).first().isVisible({ timeout: 500 });
          if (!visible) break;
          logger.info(`[AWS] ⏳ Esperando loader: ${sel}`);
          await this.sleep(500);
        } catch { break; }
      }
    }
  }

  private async waitForDomStable(stableMs = 1_000, timeout = 15_000): Promise<void> {
    try {
      await this.pg.evaluate(
        ({ stableMs, timeout }) =>
          new Promise<void>((resolve) => {
            let timer: ReturnType<typeof setTimeout>;
            const maxTimer = setTimeout(resolve, timeout);
            const observer = new MutationObserver(() => {
              clearTimeout(timer);
              timer = setTimeout(() => {
                observer.disconnect();
                clearTimeout(maxTimer);
                resolve();
              }, stableMs);
            });
            observer.observe(document.body, { childList: true, subtree: true, attributes: true });
            timer = setTimeout(() => {
              observer.disconnect();
              clearTimeout(maxTimer);
              resolve();
            }, stableMs);
          }),
        { stableMs, timeout },
      );
    } catch {
      await this.sleep(stableMs);
    }
  }

  // ── Helpers ────────────────────────────────────────────────

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
