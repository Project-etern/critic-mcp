# VIDEO_BRIEF — `critic-mcp` (by Project)

Бриф для видео-студии (`c:\Green\video_studio`) на премьерный YouTube Shorts / Reels / TikTok про второй open-source продукт экосистемы **Project**.

---

## 1. Название и GitHub URL
- **Продукт:** `Critic MCP` · npm: `ui-critic-mcp` (*by Project*)
- **GitHub (Public):** `https://github.com/Project-etern/critic-mcp`
- **npm:** `https://www.npmjs.com/package/ui-critic-mcp`
- **Стек:** TypeScript (Node.js) + Playwright (headless Chromium) + официальный `@modelcontextprotocol/sdk`

---

## 2. Боль в 1 предложении
ИИ-агенты (Cursor, Claude Code, Windsurf, Antigravity) постоянно пишут *«Готово, вёрстка идеальна!»* — а на деле на мобилке вылезает горизонтальный скролл, бейджи наезжают на заголовки, кнопки режут текст и проваливают контраст, а проверка через vision-модели сжигает тонны токенов и всё равно галлюцинирует.

---

## 3. Магия в 1 предложении
**`critic-mcp`** подключается за 30 секунд как MCP-сервер (или CLI одной командой), прогоняет детерминированный DOM-рентген за **1.2 секунды и 0 LLM-токенов**, рисует точные маркеры багов на Mobile / Desktop / Telegram Mini App / Shorts 9:16 и заставляет ИИ-агента самому чинить вёрстку в цикле до строгого **`PASS (100/100)`**.

---

## 4. 3–5 строк реального кода / CLI-команд для кадра

```bash
# 1. Мгновенный DOM-рентген локального проекта (Mobile + Desktop + Telegram Mini App)
npx -y ui-critic-mcp audit http://localhost:3000 -v mobile,desktop,telegram-mini-app

# 2. Визуальное доказательство «До / После» на одном листе
npx -y ui-critic-mcp compare ./demo/broken.html ./demo/fixed.html -o ./qa-diff
```

Компактный конфиг для Cursor / Claude Code / Antigravity (4 строки JSON):

```json
{
  "mcpServers": {
    "critic": { "command": "npx", "args": ["-y", "ui-critic-mcp"] }
  }
}
```

---

## 5. Реальные цифры и бенчмарки (замерены на `demo/broken.html` → `demo/fixed.html`)
- **Потрачено LLM-токенов на аудит:** **`0`** (100% детерминированная геометрия `getBoundingClientRect` + WCAG 2.1 + safe-zones).
- **Скорость полного аудита (Mobile 390×844 + Desktop 1440×900 + аннотации + контакт-лист):** **`1.20 сек`** (`1204 ms`).
- **Скорость Telegram Mini App аудита (`390×780` + safe-zone маска):** **`0.72 сек`** (`715 ms`).
- **Демо-тест «До / После»:**
  - До (`demo/broken.html`): **`REVISE` · Score `2/100` · 15 реальных критических багов** (коллизия `#promo-badge` × `#hero-heading`, горизонтальный overflow `+150px` / `+196px`, обрезанная кнопка `+37px`, скрытый текст `+48px`, битая картинка, тач-цели `24×24px`, WCAG-контраст `1.54:1`, выход за viewport `+46px`).
  - После (`demo/fixed.html`): **`PASS` · Score `100/100` · 0 багов (`15 FIXED · 0 REMAINING · 0 REGRESSIONS`)**.
- **Автотесты:** `12/12` зелёных (Unit + Playwright E2E + SPA fixed-bottom-nav регрессия + реальный MCP stdio client↔server тест).

---

## 6. Реальные скриншоты с диска (готовы для монтажа 60fps в `Obsidian × Project`)
1. **Главный кадр «До / После» (идеально на кульминацию / финал):**  
   `c:\Project\assets\demo\before-after.png`  
   *(Показывает `REVISE → PASS`, `15 BUGS FIXED`, `SCORE 2 → 100 (+98)`, `0 LLM TOKENS`, Mobile + Desktop бок о бок с красной зоной overflow > 390px слева и чистым изумрудным PASS справа).*
2. **Контакт-лист жёсткого разбора багов (для хука «что сломано в ИИ-вёрстке»):**  
   `c:\Project\assets\demo\contact-sheet-before.png`  
   *(Красные пины `M1–M9` / `D1–D6`, штриховка `OVERFLOW > 390px`, CSS-селекторы и конкретные фиксы).*
3. **Уникальная фишка — Safe-Zones для Telegram Mini App:**  
   `c:\Project\assets\demo\tma-safe-zone.png`  
   *(Фиолетовая диагональная маска шапки Telegram Mini App `56px` и пины `T1`, `T2`, `T4` прямо на залезающей шапке).*
4. **Чистый финальный лист `PASS 100/100`:**  
   `c:\Project\assets\demo\contact-sheet-after.png`

---

## 7. Нативный мостик к `WorkIT` (1 фраза в конце ролика)
> *«Забирай `critic-mcp` на GitHub и сдавай клиентам идеально вылизанные лендинги и Telegram Mini Apps без стыдных багов на мобилке — а где брать реальных клиентов и свежие IT-заказы без демпинга, смотри в нашем **WorkIT** (`myworkit.ru` / `@liberty_workit_bot`).»*
