const stage=document.querySelector("#stage");
const viewport=document.querySelector("#viewport");
const footer=document.querySelector("#footer");

let protagonist="ALEX"; // "ALEX" | "EDUARDO"

// --- DISPOSITIVO ---
// Tela de toque (celular/tablet): textos de instrução falam em "toque",
// e celulares exigem a tela deitada (ver .rotate-overlay em style.css).
const isTouchDevice =
  matchMedia("(pointer: coarse)").matches ||
  (navigator.maxTouchPoints > 0 && matchMedia("(hover: none)").matches);

document.documentElement.dataset.input = isTouchDevice ? "touch" : "pointer";

const hint = (keyboardText, touchText) =>
  isTouchDevice ? touchText : keyboardText;

// No primeiro toque: tela cheia + orientação deitada (quando o navegador
// permite) e libera os áudios, que no celular só tocam após um gesto.
async function prepareMobileSession() {
  if (!isTouchDevice) return;

  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    }
  } catch {}

  try {
    await screen.orientation?.lock?.("landscape");
  } catch {}
}

// Altura real da tela: no celular a área útil muda ao entrar/sair de tela
// cheia ou ao esconder a barra do navegador. Recalcula e força o redesenho
// do que está posicionado na borda (ex.: botão de acessar o menu na abertura).
function syncAppHeight() {
  document.documentElement.style.setProperty("--app-height", `${window.innerHeight}px`);

  const skip = document.querySelector(".opening-skip.ready");

  if (skip) {
    skip.style.transform = "translateZ(0)";
    requestAnimationFrame(() => { skip.style.transform = ""; });
  }
}

syncAppHeight();
["resize", "orientationchange", "fullscreenchange", "webkitfullscreenchange"]
  .forEach(type => window.addEventListener(type, () => {
    syncAppHeight();
    setTimeout(syncAppHeight, 250);
  }));
window.visualViewport?.addEventListener("resize", syncAppHeight);

function unlockAudio(list) {
  try { audioCtx.resume?.(); } catch {}

  list.forEach(audio => {
    const volume = audio.volume;
    audio.muted = true;

    audio.play()
      .then(() => {
        audio.pause();
        audio.currentTime = 0;
        audio.muted = false;
        audio.volume = volume;
      })
      .catch(() => {
        audio.muted = false;
      });
  });
}

// --- SISTEMA DE ÁUDIO (Web Audio API) ---
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

function playBeep(
  frequency = 440,
  duration = 0.05,
  type = "sine",
  targetVolume = 0.05
) {
  if (muted) return;

  if (audioCtx.state === "suspended") {
    audioCtx.resume();
  }

  const oscillator = audioCtx.createOscillator();
  const gainNode = audioCtx.createGain();

  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, audioCtx.currentTime);

  gainNode.gain.setValueAtTime(targetVolume, audioCtx.currentTime);
  gainNode.gain.exponentialRampToValueAtTime(
    0.00001,
    audioCtx.currentTime + duration
  );

  oscillator.connect(gainNode);
  gainNode.connect(audioCtx.destination);

  oscillator.start();
  oscillator.stop(audioCtx.currentTime + duration);
}

const sounds = {
  click: () => playBeep(600, 0.04, "triangle", 0.03),
  advance: () => playBeep(800, 0.06, "sine", 0.04),

  alert: () => {
    playBeep(220, 0.12, "sawtooth", 0.06);
    setTimeout(
      () => playBeep(180, 0.15, "sawtooth", 0.06),
      80
    );
  },

  typewriter: () => playBeep(1200, 0.02, "square", 0.015),

  // Retorno da tela de consequência
  gain: () => {
    playBeep(660, 0.09, "triangle", 0.05);
    setTimeout(() => playBeep(990, 0.14, "triangle", 0.045), 70);
  },

  loss: () => {
    playBeep(130, 0.22, "sawtooth", 0.05);
    setTimeout(() => playBeep(95, 0.26, "square", 0.03), 40);
  },

  balance: (score) => {
    const chord = score > 0 ? [523, 659, 784] : score < 0 ? [196, 233, 277] : [392, 494, 587];
    chord.forEach((f, i) => setTimeout(() => playBeep(f, 0.5, "sine", 0.035), i * 60));
  }
};

// --- ARQUIVOS DE ÁUDIO ---
const somRua = new Audio("./crowd-street.mp3");
somRua.loop = true;
somRua.volume = 0.25;
somRua.preload = "auto";

const somRachadura = new Audio("./dry-crack.mp3");
somRachadura.preload = "auto";

const somRising = new Audio("./rising.mp3");
somRising.preload = "auto";

const somTitle = new Audio("./title.mp3");
somTitle.preload = "auto";

function tocarRua() {
  if (muted) return;

  somRua.currentTime = 0;

  somRua.play().catch(error => {
    console.warn("Falha ao tocar som da rua:", error);
  });
}

function pararSomRua() {
  somRua.pause();
  somRua.currentTime = 0;
}

function tocarRachadura() {
  if (muted) return;

  somRachadura.currentTime = 0;

  somRachadura.play().catch(error => {
    console.warn("Falha ao tocar a rachadura:", error);
  });
}

function tocarRising() {
  if (muted) return;

  somRising.currentTime = 0;

  somRising.play().catch(error => {
    console.warn("Falha ao tocar o som de subida:", error);
  });
}

function tocarTitle() {
  if (muted) return;

  somTitle.currentTime = 0;

  somTitle.play().catch(error => {
    console.warn("Falha ao tocar o som do título:", error);
  });
}

// Estados da cena Visual Novel
let dialogueStep = 0;
let typingTimer = null;
let isTyping = false;
let currentFullText = "";

// ---------------------------------------------------------------
// CONTEÚDO EM DADOS
// Textos, escolhas, menu, hierarquia e tempos da abertura ficam em ./data.
// As estruturas abaixo mantêm os nomes antigos para o restante do código
// continuar igual; loadContent() as preenche antes do primeiro render().
// ---------------------------------------------------------------
let alexDialogue = [];
let eduardoDialogue = [];
let incidentScenes = {};
let choicesByCharacter = {};
let consequencesByCharacter = {};
let labels = [];
let menuItems = [];
let hierarchyLevels = [];
let openingIds = [];
let openingTimeline = {};
let abertura_pessoas = {};

async function loadJson(path) {
  const response = await fetch(path, { cache: "no-cache" });

  if (!response.ok) {
    throw new Error(`${path}: HTTP ${response.status}`);
  }

  return response.json();
}

// Percorre a cena a partir de "inicio", seguindo "proximo" de fala em fala.
// Um "proximo" que comece com "@" (ex.: "@escolha") encerra a cena.
function sceneToDialogue(scene) {
  const byId = new Map(scene.falas.map(fala => [fala.id, fala]));
  const sequence = [];
  const visited = new Set();
  let id = scene.inicio;

  while (id && byId.has(id) && !visited.has(id)) {
    visited.add(id);

    const fala = byId.get(id);

    sequence.push({
      id: fala.id,
      sender: fala.quem,
      text: fala.texto,
      type: fala.tipo,
      camera: fala.camera || "fullscreen"
    });

    id = fala.proximo;
  }

  return sequence;
}

async function loadContent() {
  const [comum, abertura, escolhas, cenaAlex, cenaEduardo] =
    await Promise.all([
      loadJson("./data/comum.json"),
      loadJson("./data/abertura.json"),
      loadJson("./data/escolhas.json"),
      loadJson("./data/cenas/incidente-alex.json"),
      loadJson("./data/cenas/incidente-eduardo.json")
    ]);

  labels = comum.rotulos;
  menuItems = comum.menu;
  hierarchyLevels = comum.hierarquia;

  openingIds = abertura.camadas;
  openingTimeline = abertura.tempos;
  abertura_pessoas = abertura.pessoas || {};

  incidentScenes = {
    ALEX: cenaAlex,
    EDUARDO: cenaEduardo
  };

  alexDialogue = sceneToDialogue(cenaAlex);
  eduardoDialogue = sceneToDialogue(cenaEduardo);

  choicesByCharacter = {};
  consequencesByCharacter = {};

  for (const character of ["ALEX", "EDUARDO"]) {
    const options = escolhas[character] || [];

    choicesByCharacter[character] = options.map(option => ({
      key: option.chave,
      title: option.titulo,
      detail: option.detalhe
    }));

    consequencesByCharacter[character] = Object.fromEntries(
      options.map(option => [
        option.chave,
        {
          headline: option.consequencia.manchete,
          base: option.consequencia.base,
          top: option.consequencia.topo,
          impacts: option.consequencia.impactos
        }
      ])
    );
  }
}

let screen = 0;
let menuSelected = 0;
let selected = 1;
let decision = "B";
let muted = false;
let openingReady = false;
let openingTimers = [];
let openingAnimations = [];
let openingSmil = [];
let openingLoadToken = 0;

const eye = text => `<p class="eye">${text}</p>`;

const templates = {
  start: () => `
    <button
      class="start-screen"
      aria-label="Iniciar Data Valley"
      data-ready="${preload.ready}"
    >
      <span>DATA VALLEY // SISTEMA EM ESPERA</span>

      <div class="preload" aria-live="polite">
        <div class="preload-bar"><i id="preload-fill" style="width:${preload.percent}%"></i></div>
        <small id="preload-label">${preloadLabel()}</small>
      </div>

      <strong>${hint("PRESSIONE QUALQUER TECLA", "TOQUE PARA COMEÇAR")}</strong>
      <small class="start-sub">${hint("PRESS ANY KEY", "TAP TO START")}</small>
    </button>
  `,

  opening: () => `
    <div
      class="cinematic-opening"
      data-opening-ready="false"
      data-opening-playing="false"
      data-opening-fault="none"
      data-opening-phase="loading"
    >
      <div class="opening-camera">
        <div
          id="opening-art"
          class="opening-art"
          role="img"
          aria-label="A câmera se aproxima do letreiro NovaBank e sobe pela fachada até o céu"
        ></div>
      </div>

      <div class="opening-vignette"></div>

      <div class="opening-system">
        <span>NOVABANK</span>
        <i></i>
        <span data-opening-status>CARREGANDO FACHADA</span>
      </div>

      <div class="opening-title">
        ${eye("SISTEMA NARRATIVO // ONLINE")}
        <h2 class="massive">DATA VALLEY</h2>

        <p class="opening">
          Eu poderia começar explicando o que é uma narrativa interativa.<br>
          <strong>Mas prefiro mostrar como ela funciona.</strong>
        </p>
      </div>

      <button class="opening-skip" disabled>
        ${hint("ENTER · ACESSAR MENU", "TOQUE · ACESSAR MENU")}
      </button>
    </div>
  `,

  menu: () => `
    <div class="menu">
      <div class="brand">
        <p>NOVABANK / ÍNDICE NARRATIVO</p>

        <h1>
          DATA<br>
          <span>VALLEY</span>
        </h1>

        <em>Toda decisão percorre o banco.</em>
      </div>

      <nav>
        ${menuItems.map((item, index) => `
          <button
            data-target="${item.target}"
            class="${menuSelected === index ? "primary" : ""}"
          >
            <b>${menuSelected === index ? "▶" : "·"}</b>

            <span>
              ${item.label}
              <small>${item.detail}</small>
            </span>
          </button>
        `).join("")}

        <p>${hint("↑ ↓ NAVEGAR · ENTER INICIAR CAPÍTULO", "TOQUE PARA INICIAR O CAPÍTULO")}</p>
      </nav>
    </div>
  `,

  story: () => `
    <div class="story">
      ${eye("01 // A HISTÓRIA")}

      <h2>
        DOIS EXTREMOS.<br>
        <span>UMA HISTÓRIA EM COMUM.</span>
      </h2>

      <p class="logline">
        Na NovaBank recém-adquirida,
        <strong>Alex Rocha</strong> tenta conquistar seu primeiro emprego
        na base da organização, enquanto <strong>Eduardo</strong>
        arrisca tudo para reconstruí-la do topo.
      </p>

      <div class="story-axis">
        <article>
          <small>BASE // PRIMEIRO EMPREGO</small>
          <b>ALEX</b>
          <p>Precisa provar que está pronto para crescer.</p>
        </article>

        <i><span>SEM SE CONHECEREM</span></i>

        <article>
          <small>TOPO // MAIOR APOSTA</small>
          <b>EDUARDO</b>
          <p>Precisa provar que é capaz de transformar o banco.</p>
        </article>
      </div>

      <blockquote>
        Eles ainda não se conhecem — mas as decisões de um começam
        a transformar a vida do outro.
      </blockquote>
    </div>
  `,

  perspective: () => `
    <div class="perspective-screen">
      ${eye("01.5 // PONTO DE VISTA")}

      <h2>
        QUEM VOCÊ VAI<br>
        <span>ACOMPANHAR?</span>
      </h2>

      <div class="character-select">
        ${["ALEX", "EDUARDO"].map(who => characterCard(who, {
          attr: "data-protagonist",
          selected: protagonist === who,
          played: played.has(who)
        })).join("")}
      </div>

      <div class="confirm-row">
        <button class="confirm-btn" data-next>
          ACOMPANHAR ${protagonist === "ALEX" ? "ALEX" : "EDUARDO"} →
        </button>

        <p class="select-hint">
          ${hint("CLIQUE PARA SELECIONAR · CLIQUE DE NOVO OU ENTER PARA CONFIRMAR", "TOQUE PARA SELECIONAR · TOQUE DE NOVO PARA CONFIRMAR")}
        </p>
      </div>
    </div>
  `,

  world: () => `
    <div class="editorial world">
      <div>
        ${eye("02 // O MUNDO")}

        <h2>
          A NOVABANK.<br>
          <span>UMA ORGANIZAÇÃO EM TRANSFORMAÇÃO.</span>
        </h2>
      </div>

      <div class="premise">
        <div>
          <strong>MUDOU DE MÃOS</strong>

          <p>
            Recém-adquirida, pressionada por resultados e obrigada
            a se modernizar para provar que ainda tem futuro.
          </p>
        </div>

        <blockquote>
          Entre a presidência e a operação existem dezenas de áreas,
          centenas de profissionais e milhares de decisões.
        </blockquote>
      </div>
    </div>
  `,

  question: () => `
    <div class="hierarchy hierarchy-building-view">
      <div class="order">
        ${eye("03 // UMA PERGUNTA NO TOPO")}

        <blockquote>
          “Quero saber por que a margem dos cartões caiu.<br>
          <strong>A reunião é amanhã, às nove.</strong>”
        </blockquote>

        <p>
          Eduardo ainda não sabe quem precisará encontrar a resposta.
        </p>
      </div>

      <div class="flow-container">
        <div
          id="hierarchy-building"
          class="building-bg-silhouette"
          aria-hidden="true"
        ></div>

        <div class="flow-spine" aria-hidden="true"></div>

        <div class="flow">
          ${hierarchyLevels.map(level => `
            <div
              class="level l${Number(level.step) - 1}"
              data-floor="${level.floor}"
              style="--floor-y:${level.position}"
            >
              <span>${level.step}</span>
              <b>${level.text}</b>
              <small>ANDAR ${level.floor}</small>
            </div>
          `).join("")}
        </div>
      </div>
    </div>
  `,

  incident: () => {
    const isAlex = protagonist === "ALEX";
    const activeDialogue = isAlex ? alexDialogue : eduardoDialogue;
    const current = activeDialogue[dialogueStep];
    const isLastStep = dialogueStep === activeDialogue.length - 1;

    return `
      <div class="vn-scene" data-scene="${incidentScenes[protagonist]?.id || ""}">
        <div class="vn-environment">
          <div id="vn-svg-container" class="vn-art-container"></div>
        </div>

        <div class="vn-dialogue-box ${current.type}" id="vn-dialogue-box">
          <div class="vn-sender" id="vn-sender">${current.sender}</div>

          <p class="vn-text" id="vn-dialogue-text"></p>

          <div class="vn-controls">
            <small id="vn-step">${stepLabel()}</small>
          </div>
        </div>
      </div>
    `;
  },

  choice: () => {
    const currentChoices = choicesByCharacter[protagonist];
    const isAlex = protagonist === "ALEX";

    return `
      <div class="decision">
        <div class="incident">
          ${eye("05 // A ESCOLHA")}

          <h2>
            ${isAlex
              ? "ALEX PRECISA<br>DECIDIR AGORA."
              : "EDUARDO PRECISA<br>DEFINIR A ORDEM."}
          </h2>

          <p>
            Não há uma resposta sem custo. Cada caminho protege alguma
            coisa — e coloca outra em risco.
          </p>
        </div>

        <div class="choice">
          <h3>
            O que ${isAlex ? "Alex" : "Eduardo"} deve fazer?
          </h3>

          ${currentChoices.map((choice, index) => `
            <button
              data-choice="${index}"
              class="${selected === index ? "selected" : ""}"
            >
              <b>${choice.key}</b>

              <span>
                <strong>${choice.title}</strong>
                <small>${choice.detail}</small>
              </span>
            </button>
          `).join("")}

          <button class="confirm-btn" data-next>
            CONFIRMAR ${currentChoices[selected]?.key || ""} →
          </button>

          <p>${hint("CLIQUE PARA SELECIONAR · CLIQUE DE NOVO OU ENTER PARA CONFIRMAR", "TOQUE PARA SELECIONAR · TOQUE DE NOVO PARA CONFIRMAR")}</p>
        </div>
      </div>
    `;
  },

  result: () => {
    const currentChoices = choicesByCharacter[protagonist];
    const key = currentChoices[selected]?.key || "B";
    const result = consequencesByCharacter[protagonist][key];

    // Impactos: [indicador, seta, efeito, intensidade]. A cor vem do efeito.
    const impacts = (result.impacts || []).map(([metric, arrow, effect, level]) => ({
      metric,
      arrow,
      positive: effect ? effect === "positivo" : arrow === "↑",
      level: Math.max(1, Math.min(3, Number(level) || 2))
    }));

    const gains = impacts.filter(i => i.positive);
    const losses = impacts.filter(i => !i.positive);
    const score = gains.reduce((t, i) => t + i.level, 0) - losses.reduce((t, i) => t + i.level, 0);

    const card = (impact, index) => `
      <article
        class="impact-card ${impact.positive ? "gain" : "loss"}"
        data-reveal
        data-sound="${impact.positive ? "gain" : "loss"}"
        style="--n:${index}"
      >
        <span class="impact-tag">${impact.positive ? "▲ GANHO" : "▼ PERDA"}</span>
        <strong>${impact.metric}</strong>
        <span class="impact-arrow" aria-label="${impact.arrow === "↑" ? "sobe" : "desce"}">${impact.arrow}</span>
        <span class="impact-meter" aria-label="intensidade ${impact.level} de 3">
          ${[1, 2, 3].map(n => `<i class="${n <= impact.level ? "on" : ""}"></i>`).join("")}
        </span>
      </article>
    `;

    const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const verdict = score > 0 ? "SALDO POSITIVO" : score < 0 ? "SALDO NEGATIVO" : "SALDO EQUILIBRADO";

    const impactsHtml = impacts.length ? `
      <section class="impact-panel">
        <div class="impact-head">
          <span>IMPACTOS SISTÊMICOS</span>
          <span
            class="impact-balance ${score > 0 ? "up" : score < 0 ? "down" : "even"}"
            data-reveal
            data-sound="balance"
            data-score="${score}"
          >
            ${plural(gains.length, "GANHO", "GANHOS")} · ${plural(losses.length, "PERDA", "PERDAS")} — ${verdict}
          </span>
        </div>

        <div class="impact-columns">
          <div class="impact-col gains">
            <h4>O QUE MELHOROU</h4>
            ${gains.map(card).join("") || '<p class="impact-empty">Nenhum ganho.</p>'}
          </div>

          <div class="impact-col losses">
            <h4>O QUE PIOROU</h4>
            ${losses.map(card).join("") || '<p class="impact-empty">Nenhuma perda.</p>'}
          </div>
        </div>
      </section>
    ` : "";

    return `
      <div class="consequences narrative-result">
        <div class="result-title">
          <div>
            ${eye("06 // CONSEQUÊNCIA")}
            <h2 data-reveal>${result.headline}</h2>
          </div>

          <p>
            PROTAGONISTA: ${protagonist} | DECISÃO ${key}
          </p>
        </div>

        <div class="consequence-path">
          <article class="at-base" data-reveal>
            <small>NA BASE</small>
            <p>${result.base}</p>
          </article>

          <i data-reveal>↑</i>

          <article class="at-top" data-reveal>
            <small>NO TOPO</small>
            <p>${result.top}</p>
          </article>
        </div>

        ${impactsHtml}

        <blockquote data-reveal>
          Não existe apenas uma resposta técnica.<br>
          <strong>Existem consequências humanas.</strong>
        </blockquote>
      </div>
    `;
  },

  how: () => `
    <div class="how narrative-how">
      ${eye("07 // COMO FUNCIONA")}

      <h2>
        O ESPECTADOR NÃO<br>
        ACOMPANHA APENAS A HISTÓRIA.
      </h2>

      <p class="participates">
        Ele participa das decisões.
      </p>

      <div class="human-loop">
        <span>UMA PESSOA DECIDE</span>
        <i>→</i>
        <strong>OUTRA PESSOA VIVE A CONSEQUÊNCIA</strong>
      </div>

      <p>
        Algumas escolhas nascem de conflitos humanos. Outras envolvem
        situações reais de dados, tecnologia e negócios. Todas alteram
        a narrativa.
      </p>
    </div>
  `,

  creator: () => `
    <div class="creator">
      <div>
        ${eye("08 // ARQUIVO DO CRIADOR")}

        <h2>
          LEANDRO<br>
          <span>ESVAEL</span>
        </h2>

        <a
          class="studio-link"
          href="https://stone-and-tale.itch.io/"
          target="_blank"
          rel="noopener"
          aria-label="Stone and Tale: outros jogos do autor (abre em nova aba)"
        >
          <img src="img/stone-and-tale.png" alt="" width="44" height="44">
          <span>
            <small>UM JOGO</small>
            <strong>STONE AND TALE</strong>
            <em>OUTROS JOGOS DO AUTOR ↗</em>
          </span>
        </a>
      </div>

      <div class="file">
        <p>ENGENHEIRO</p>
        <p>PROFISSIONAL DE DADOS</p>
        <p>+ DE UMA DÉCADA NO SETOR FINANCEIRO</p>
        <p>BANCOS · NEGÓCIOS · METAS · TECNOLOGIA</p>

        <blockquote>
          “O Data Valley nasce do encontro entre aquilo que a tecnologia
          promete, aquilo que os negócios exigem e aquilo que as pessoas
          realmente vivem dentro das organizações.”
        </blockquote>
      </div>
    </div>
  `,

  ending: () => {
    const other = protagonist === "ALEX" ? "EDUARDO" : "ALEX";
    const both = played.has("ALEX") && played.has("EDUARDO");

    return `
    <div class="ending">
      ${eye("DATA VALLEY")}

      <h2>
        TODA DECISÃO<br>
        <span>PERCORRE O BANCO.</span>
      </h2>

      <p>
        ${both
          ? "Você viu <strong>os dois lados</strong> da mesma decisão."
          : `Você viveu esta história como <strong>${protagonist}</strong>.<br>
             Agora veja a mesma decisão pelo outro lado, com <strong>${other}</strong>.`}
      </p>

      <div class="character-select ending-cards">
        ${["ALEX", "EDUARDO"].map(who => characterCard(who, {
          attr: "data-ending-pick",
          selected: endingPick === who,
          played: played.has(who),
          cta: !played.has(who) ? "A MESMA DECISÃO, DO OUTRO LADO" : ""
        })).join("")}
      </div>

      <div class="ending-actions">
        <button class="ending-end ${endingPick === "END" ? "selected" : ""}" data-ending-pick="END">
          ENCERRAR ›
        </button>
      </div>
    </div>
  `;
  }
};

// ---------------------------------------------------------------
// PERSONAGENS JOGADOS E CARTÕES
// O mesmo cartão aparece na escolha do protagonista e no encerramento.
// "played" guarda (na sessão) quem já chegou à consequência.
// ---------------------------------------------------------------
const CHARACTER_CARDS = {
  ALEX: {
    tag: "BASE // PRIMEIRO EMPREGO",
    text: "Na base da engenharia, lidando com inconsistências técnicas e a pressão do prazo.",
    src: "alex-pondering.svg",
    crop: "150 85 600 180"
  },
  EDUARDO: {
    tag: "TOPO // MAIOR APOSTA",
    text: "No topo da presidência, cobrando clareza nos resultados antes da reunião de amanhã, às 09h.",
    src: "eduardo-pondering.svg",
    crop: "0 85 600 180"
  }
};

const played = new Set((() => {
  try { return JSON.parse(sessionStorage.getItem("dv-played") || "[]"); } catch { return []; }
})());

function markPlayed(who) {
  played.add(who);
  try { sessionStorage.setItem("dv-played", JSON.stringify([...played])); } catch {}
}

// No encerramento: "ALEX", "EDUARDO" ou "END" (encerrar e ir ao criador).
let endingPick = "END";

function defaultEndingPick() {
  const other = protagonist === "ALEX" ? "EDUARDO" : "ALEX";
  return played.has(other) ? "END" : other;
}

function characterCard(who, { attr, selected, played: done, cta = "" }) {
  const card = CHARACTER_CARDS[who];

  return `
    <button ${attr}="${who}" class="char-card ${selected ? "selected" : ""} ${done ? "played" : ""}">
      <svg class="char-thumb" viewBox="${card.crop}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <image href="${card.src}" width="800" height="450"/>
      </svg>

      <span class="char-body">
        <small>${card.tag}</small>
        ${done ? '<em class="char-seal">✓ JOGADO</em>' : ""}
        <strong>${who}</strong>
        <p>${cta && selected ? `<b>${cta}</b>` : card.text}</p>
      </span>
    </button>
  `;
}

function playAs(who) {
  protagonist = who;
  dialogueStep = 0;
  selected = 1;
  track("dv_jogar_de_novo", { dv_protagonista: who });
  setScreen(7);
}

function endingAction() {
  if (endingPick === "END") {
    setScreen(12);
    return;
  }

  playAs(endingPick);
}

function cycleEndingPick(step) {
  const order = ["ALEX", "EDUARDO", "END"];
  endingPick = order[(order.indexOf(endingPick) + step + order.length) % order.length];
  sounds.click();
  render();
}

// Eventos para o Google Tag Manager (dataLayer). Sem a tag, não faz nada.
function track(event, data = {}) {
  try {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event, ...data });
  } catch {}
}

const views = [
  templates.start,
  templates.opening,
  templates.menu,
  templates.story,
  templates.perspective,
  templates.world,
  templates.question,
  templates.incident,
  templates.choice,
  templates.result,
  templates.how,
  templates.ending,
  templates.creator
];

function stopOpening() {
  openingLoadToken += 1;

  peopleClock?.stop();
  peopleClock = null;

  openingTimers.forEach(clearTimeout);
  openingTimers = [];

  openingAnimations.forEach(animation => animation.cancel());
  openingAnimations = [];

  openingSmil.forEach(animation => animation.endElement?.());
  openingSmil = [];

  pararSomRua();

  somRising.pause();
  somRising.currentTime = 0;
}

function stopTypewriter() {
  if (typingTimer) {
    clearInterval(typingTimer);
    typingTimer = null;
  }

  isTyping = false;
}

function startTypewriter(textOverride) {
  stopTypewriter();

  const textEl = document.getElementById("vn-dialogue-text");
  if (!textEl) return;

  const activeDialogue = protagonist === "ALEX"
    ? alexDialogue
    : eduardoDialogue;

  const current = activeDialogue[dialogueStep];

  currentFullText = textOverride ?? current.text;
  textEl.textContent = "";
  isTyping = true;

  let index = 0;

  typingTimer = setInterval(() => {
    textEl.textContent += currentFullText.charAt(index);
    sounds.typewriter();

    index++;

    if (index >= currentFullText.length) {
      clearInterval(typingTimer);
      typingTimer = null;
      isTyping = false;
    }
  }, 25);
}

function advanceDialogue() {
  sounds.advance();

  if (isTyping) {
    stopTypewriter();

    const activeDialogue = protagonist === "ALEX"
      ? alexDialogue
      : eduardoDialogue;

    document.getElementById("vn-dialogue-text").textContent =
      currentFullText || activeDialogue[dialogueStep].text;

    return;
  }

  // Saindo de uma inspeção (ou de um aviso): volta à fala atual.
  if (inspecting) {
    inspecting = null;
    showSceneStep({ typed: false });
    return;
  }

  // Última fala: só segue para a escolha com as pistas exigidas.
  if (
    dialogueStep === currentSequence().length - 1 &&
    missingClues().length
  ) {
    showNotice(currentScene()?.para_decidir?.aviso ||
      "Examine a cena antes de decidir.");
    return;
  }

  const activeDialogue = protagonist === "ALEX"
    ? alexDialogue
    : eduardoDialogue;

  if (dialogueStep < activeDialogue.length - 1) {
    dialogueStep++;
    showSceneStep();
  } else {
    dialogueStep = 0;
    next();
  }
}


// ---------------------------------------------------------------
// RELÓGIO DAS PESSOAS DA ABERTURA
// As animações dos pedestres (SMIL) são convertidas para um relógio próprio
// em JavaScript. Assim dá para desacelerar ou parar só as pessoas (ex.: no
// zoom e no estalo do letreiro) sem afetar carros, câmera ou letreiro.
// Configuração em data/abertura.json → "pessoas".
// ---------------------------------------------------------------
function parseSmilTime(value) {
  if (!value) return 0;
  const match = String(value).trim().match(/^(-?[\d.]+)(ms|s)?$/);
  if (!match) return 0;
  const number = Number(match[1]);
  return match[2] === "ms" ? number / 1000 : number;
}

function interpolateKeys(keyTimes, values, t) {
  if (values.length === 1) return values[0];

  let index = 0;
  while (index < keyTimes.length - 2 && t > keyTimes[index + 1]) index += 1;

  const t0 = keyTimes[index];
  const t1 = keyTimes[index + 1];
  const local = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 0;
  const a = values[index];
  const b = values[index + 1];

  return a.map((value, i) => value + (b[i] - value) * local);
}

function polylineFrom(path) {
  const numbers = (path.match(/-?[\d.]+/g) || []).map(Number);
  const points = [];
  for (let i = 0; i + 1 < numbers.length; i += 2) points.push([numbers[i], numbers[i + 1]]);

  const lengths = [0];
  for (let i = 1; i < points.length; i += 1) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    lengths.push(lengths[i - 1] + Math.hypot(x1 - x0, y1 - y0));
  }

  return { points, lengths, total: lengths[lengths.length - 1] || 1 };
}

function pointAlong(line, fraction) {
  const distance = Math.min(1, Math.max(0, fraction)) * line.total;
  let i = 1;
  while (i < line.lengths.length - 1 && line.lengths[i] < distance) i += 1;

  const d0 = line.lengths[i - 1];
  const d1 = line.lengths[i];
  const local = d1 > d0 ? (distance - d0) / (d1 - d0) : 0;
  const [x0, y0] = line.points[i - 1];
  const [x1, y1] = line.points[i] || line.points[i - 1];

  return [x0 + (x1 - x0) * local, y0 + (y1 - y0) * local];
}

function createPeopleClock(root) {
  const tracks = [];

  root.querySelectorAll("animate, animateTransform, animateMotion").forEach(node => {
    const target = node.parentElement;
    if (!target) return;

    const dur = parseSmilTime(node.getAttribute("dur"));
    if (!dur) return;

    const kind = node.localName;
    const rawValues = (node.getAttribute("values") || "").split(";").map(v => v.trim()).filter(Boolean);
    const values = rawValues.map(v => v.split(/[\s,]+/).map(Number));
    const keyTimesAttr = node.getAttribute("keyTimes");

    const evenly = count => Array.from({ length: count }, (_, i) => (count > 1 ? i / (count - 1) : 0));

    const track = {
      kind,
      target,
      attribute: node.getAttribute("attributeName"),
      type: node.getAttribute("type"),
      dur,
      begin: parseSmilTime(node.getAttribute("begin")),
      values,
      keyTimes: keyTimesAttr ? keyTimesAttr.split(";").map(Number) : evenly(values.length)
    };

    if (kind === "animateMotion") {
      track.line = polylineFrom(node.getAttribute("path") || "");
      const keyPoints = node.getAttribute("keyPoints");
      track.keyPoints = keyPoints ? keyPoints.split(";").map(v => [Number(v)]) : null;
      track.keyTimes = keyTimesAttr ? keyTimesAttr.split(";").map(Number) : [0, 1];
    }

    tracks.push(track);
    node.remove();
  });

  const clock = {
    time: 0,
    rate: 1,
    ramp: null,
    frame: null,
    last: null,

    apply() {
      for (const track of tracks) {
        const local = (((clock.time - track.begin) % track.dur) + track.dur) % track.dur;
        const t = local / track.dur;

        if (track.kind === "animateMotion") {
          const fraction = track.keyPoints
            ? interpolateKeys(track.keyTimes, track.keyPoints, t)[0]
            : t;
          const [x, y] = pointAlong(track.line, fraction);
          track.target.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
          continue;
        }

        const value = interpolateKeys(track.keyTimes, track.values, t);

        if (track.kind === "animate") {
          track.target.setAttribute(track.attribute, value[0].toFixed(3));
        } else if (track.type === "rotate") {
          track.target.setAttribute("transform", `rotate(${value.map(v => v.toFixed(2)).join(" ")})`);
        } else if (track.type === "translate") {
          track.target.setAttribute("transform", `translate(${value[0].toFixed(2)} ${(value[1] ?? 0).toFixed(2)})`);
        } else if (track.type === "scale") {
          track.target.setAttribute("transform", `scale(${value[0].toFixed(3)} ${(value[1] ?? value[0]).toFixed(3)})`);
        }
      }
    },

    // Muda a velocidade das pessoas de forma gradual (ease-out).
    setRate(target, duration = 0) {
      if (duration <= 0) {
        clock.rate = target;
        clock.ramp = null;
        return;
      }

      clock.ramp = { from: clock.rate, to: target, start: performance.now(), duration };
    },

    start() {
      clock.stop();
      clock.last = performance.now();

      const tick = now => {
        const dt = Math.min(0.1, (now - clock.last) / 1000);
        clock.last = now;

        if (clock.ramp) {
          const p = Math.min(1, (now - clock.ramp.start) / clock.ramp.duration);
          const eased = 1 - Math.pow(1 - p, 3);
          clock.rate = clock.ramp.from + (clock.ramp.to - clock.ramp.from) * eased;
          if (p >= 1) clock.ramp = null;
        }

        clock.time += dt * clock.rate;
        clock.apply();
        clock.frame = requestAnimationFrame(tick);
      };

      clock.apply();
      clock.frame = requestAnimationFrame(tick);
    },

    stop() {
      if (clock.frame) cancelAnimationFrame(clock.frame);
      clock.frame = null;
    }
  };

  clock.apply();
  return clock;
}

let peopleClock = null;

// ---------------------------------------------------------------
// PRÉ-CARREGAMENTO DA INTRO
// Na tela inicial: baixa e pré-renderiza a fachada (SVG da abertura) e
// carrega os áudios da intro. A mensagem para começar só aparece quando
// tudo está pronto, para a abertura não travar na primeira vez.
// As demais cenas continuam carregando sob demanda.
// ---------------------------------------------------------------
const preload = {
  ready: false,
  percent: 0,
  step: "PREPARANDO",
  svgText: null,
  svgNode: null,
  started: false
};

const PRELOAD_WEIGHTS = { svg: 50, warm: 20, audio: 30 };

function preloadLabel() {
  return preload.ready
    ? "INTRO CARREGADA · 100%"
    : `CARREGANDO ${preload.step} · ${Math.round(preload.percent)}%`;
}

function updatePreloadUi() {
  const fill = document.getElementById("preload-fill");
  const label = document.getElementById("preload-label");
  const button = viewport.querySelector(".start-screen");

  if (fill) fill.style.width = `${preload.percent}%`;
  if (label) label.textContent = preloadLabel();
  if (button) button.dataset.ready = String(preload.ready);
}

async function fetchTextWithProgress(url, onProgress) {
  const response = await fetch(url, { cache: "no-cache" });

  if (!response.ok) {
    throw new Error(`${url}: HTTP ${response.status}`);
  }

  const total = Number(response.headers.get("content-length")) || 0;

  if (!response.body || !total) {
    const text = await response.text();
    onProgress(1);
    return text;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress(Math.min(1, received / total));
  }

  const bytes = new Uint8Array(received);
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }

  return new TextDecoder("utf-8").decode(bytes);
}

function parseOpeningSvg(source) {
  const parsed = new DOMParser().parseFromString(source, "image/svg+xml");

  if (
    parsed.querySelector("parsererror") ||
    parsed.documentElement.localName !== "svg"
  ) {
    throw new Error("SVG inválido");
  }

  const svg = document.importNode(parsed.documentElement, true);

  svg.removeAttribute("width");
  svg.removeAttribute("height");
  svg.classList.add("opening-art-svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");

  // Pedestres passam a ser movidos pelo relógio das pessoas.
  const people = svg.querySelector("#layer-people");
  svg.__peopleClock = people ? createPeopleClock(people) : null;

  return svg;
}

const nextFrame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));

function waitForAudio(audio, timeout = 8000) {
  return new Promise(resolve => {
    if (audio.readyState >= 4) {
      resolve();
      return;
    }

    let timer = null;

    const finish = () => {
      clearTimeout(timer);
      audio.removeEventListener("canplaythrough", finish);
      audio.removeEventListener("error", finish);
      resolve();
    };

    audio.addEventListener("canplaythrough", finish);
    audio.addEventListener("error", finish);
    timer = setTimeout(finish, timeout);
    audio.load();
  });
}

async function startPreload() {
  if (preload.started) return;
  preload.started = true;

  const done = { svg: 0, warm: 0, audio: 0 };

  const refresh = (step) => {
    if (step) preload.step = step;

    preload.percent = Object.keys(PRELOAD_WEIGHTS)
      .reduce((sum, key) => sum + PRELOAD_WEIGHTS[key] * done[key], 0);

    updatePreloadUi();
  };

  const introAudios = [somRua, somRachadura, somRising, somTitle];
  let audioReady = 0;

  // Áudios em paralelo com a fachada.
  const audioTask = Promise.all(
    introAudios.map(audio =>
      waitForAudio(audio).then(() => {
        audioReady += 1;
        done.audio = audioReady / introAudios.length;
        refresh();
      })
    )
  );

  try {
    refresh("FACHADA");

    preload.svgText = await fetchTextWithProgress(
      "./novabank-opening.svg",
      ratio => {
        done.svg = ratio;
        refresh();
      }
    );

    done.svg = 1;
    refresh("CENA");

    // Pré-renderiza a fachada uma vez, escondida atrás da tela inicial:
    // o navegador interpreta, calcula estilos e pinta antes da abertura.
    const warm = document.getElementById("preload-warm");
    const svg = parseOpeningSvg(preload.svgText);

    warm?.replaceChildren(svg);
    await nextFrame();
    await nextFrame();

    preload.svgNode = svg;
    done.warm = 1;
    refresh("ÁUDIO");
  } catch (error) {
    console.warn("Data Valley: pré-carregamento da fachada falhou", error);
    done.svg = 1;
    done.warm = 1;
  }

  await audioTask;

  preload.ready = true;
  preload.percent = 100;
  updatePreloadUi();
}

// ---------------------------------------------------------------
// REVELAÇÃO DA CONSEQUÊNCIA
// Título → base → seta → topo → impactos (um a um, ganhos antes das
// perdas) → balanço → frase final, com som de retorno em cada impacto.
// Toque/Enter durante a sequência mostra tudo de uma vez.
// ---------------------------------------------------------------
let revealTimers = [];
let revealRunning = false;

function clearReveal() {
  revealTimers.forEach(clearTimeout);
  revealTimers = [];
  revealRunning = false;
}

function showRevealItem(item, withSound = true) {
  if (item.classList.contains("shown")) return;

  item.classList.add("shown");

  if (!withSound) return;

  const kind = item.dataset.sound;

  if (kind === "gain") sounds.gain();
  else if (kind === "loss") sounds.loss();
  else if (kind === "balance") sounds.balance(Number(item.dataset.score));
}

function finishReveal() {
  const root = viewport.querySelector(".narrative-result");
  if (!root) return;

  clearReveal();
  root.querySelectorAll("[data-reveal]").forEach(item => showRevealItem(item, false));
  root.dataset.revealing = "false";
}

function startReveal() {
  const root = viewport.querySelector(".narrative-result");
  if (!root) return;

  clearReveal();

  const items = [...root.querySelectorAll("[data-reveal]")];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (reduced) {
    items.forEach(item => showRevealItem(item, false));
    const balance = root.querySelector(".impact-balance");
    if (balance) sounds.balance(Number(balance.dataset.score));
    return;
  }

  // Ordem: título, base, seta, topo, cartões (na ordem da tela), balanço, frase.
  const cards = items.filter(i => i.classList.contains("impact-card"));
  const balance = items.find(i => i.classList.contains("impact-balance"));
  const head = items.filter(i => !cards.includes(i) && i !== balance && i.tagName !== "BLOCKQUOTE");
  const tail = items.filter(i => i.tagName === "BLOCKQUOTE");
  const sequence = [
    ...head.map(item => [item, 420]),
    ...cards.map(item => [item, 360]),
    ...(balance ? [[balance, 520]] : []),
    ...tail.map(item => [item, 500])
  ];

  root.dataset.revealing = "true";
  revealRunning = true;

  let at = 250;

  sequence.forEach(([item, gap]) => {
    revealTimers.push(setTimeout(() => showRevealItem(item, true), at));
    at += gap;
  });

  revealTimers.push(setTimeout(() => {
    revealRunning = false;
    root.dataset.revealing = "false";
  }, at));

  root.addEventListener("click", () => {
    if (revealRunning) finishReveal();
  });
}

// ---------------------------------------------------------------
// MOTOR DE CENA
// A arte da cena fica na tela entre as falas; cada fala só troca a caixa
// de diálogo e a câmera. As câmeras têm nome e vêm do arquivo da cena
// ("cameras": { "monitor": { "escala": 1.9, "origem": "31% 42%" } }).
// ---------------------------------------------------------------
function currentScene() {
  return incidentScenes[protagonist] || null;
}

function currentSequence() {
  return protagonist === "ALEX" ? alexDialogue : eduardoDialogue;
}

function applyCamera(name, { instant = false } = {}) {
  const scene = currentScene();
  const svg = document.querySelector("#vn-svg-container > svg");

  if (!scene || !svg) return;

  const camera = scene.cameras?.[name] || { escala: 1, origem: "50% 50%" };

  if (instant) {
    svg.style.transition = "none";
  }

  svg.style.transformOrigin = camera.origem;
  svg.style.transform = `scale(${camera.escala})`;

  if (instant) {
    svg.getBoundingClientRect();
    svg.style.transition = "";
  }

  document
    .querySelector(".vn-scene")
    ?.setAttribute("data-camera", name);
}

function showSceneStep({ typed = true } = {}) {
  const sequence = currentSequence();
  const current = sequence[dialogueStep];

  if (!current) return;

  const box = document.getElementById("vn-dialogue-box");
  const sender = document.getElementById("vn-sender");
  const step = document.getElementById("vn-step");

  if (box) box.className = `vn-dialogue-box ${current.type}`;
  if (sender) sender.textContent = current.sender;
  if (step) step.textContent = stepLabel();
  updateNextLabel();

  applyCamera(current.camera);

  if (typed) {
    startTypewriter();
  } else {
    stopTypewriter();
    currentFullText = current.text;

    const textEl = document.getElementById("vn-dialogue-text");
    if (textEl) textEl.textContent = current.text;
  }
}

// ---------------------------------------------------------------
// PONTOS CLICÁVEIS
// Definidos em "pontos" no arquivo da cena. Cada ponto destaca um grupo do
// SVG, abre uma fala de inspeção e pode registrar uma pista. "para_decidir"
// diz quais pistas liberam a escolha.
// ---------------------------------------------------------------
let inspecting = null;
const cluesFound = { ALEX: new Set(), EDUARDO: new Set() };

function sceneClues() {
  return (currentScene()?.pontos || []).filter(ponto => ponto.pista);
}

function missingClues() {
  const found = cluesFound[protagonist];
  return (currentScene()?.para_decidir?.requer || [])
    .filter(clue => !found.has(clue));
}

function stepLabel() {
  const total = currentSequence().length;
  const clues = sceneClues();
  const found = clues.filter(ponto => cluesFound[protagonist].has(ponto.pista)).length;
  const base = `PASSO ${dialogueStep + 1} DE ${total}`;

  return clues.length ? `${base} · PISTAS ${found}/${clues.length}` : base;
}

// Texto do botão AVANÇAR da barra no incidente (o painel não tem mais
// botão próprio). "wait" = falta pista: o botão fica em tom de espera.
function nextButtonState() {
  if (screen === 11) {
    return endingPick === "END"
      ? { label: "ENCERRAR", wait: false }
      : { label: `JOGAR COM ${endingPick}`, wait: false };
  }

  if (screen === 12) return { label: "VOLTAR AO MENU", wait: false };
  if (screen !== 7) return { label: "AVANÇAR", wait: false };
  if (inspecting) return { label: "VOLTAR À CENA", wait: false };

  const isLast = dialogueStep === currentSequence().length - 1;

  if (!isLast) return { label: "AVANÇAR", wait: false };

  return missingClues().length
    ? { label: "EXAMINE A CENA", wait: true }
    : { label: "IR PARA A ESCOLHA", wait: false };
}

function updateNextLabel() {
  const button = footer.querySelector(".tb-next");
  if (!button) return;

  const { label, wait } = nextButtonState();
  button.querySelector("span").textContent = label;
  button.classList.toggle("wait", wait);
}

function showInspection({ quem, tipo, texto, camera }) {
  const box = document.getElementById("vn-dialogue-box");
  const sender = document.getElementById("vn-sender");
  const step = document.getElementById("vn-step");

  if (box) box.className = `vn-dialogue-box ${tipo || "inspect"}`;
  if (sender) sender.textContent = quem || "";
  if (step) step.textContent = stepLabel();
  updateNextLabel();
  if (camera) applyCamera(camera);

  startTypewriter(texto);
}

function showNotice(texto) {
  sounds.alert();
  inspecting = { aviso: true };
  showInspection({ quem: "SISTEMA // AVISO", tipo: "system", texto });
}

function inspectHotspot(ponto, element) {
  if (screen !== 7) return;

  sounds.click();
  stopTypewriter();
  inspecting = ponto;

  if (ponto.pista) {
    cluesFound[protagonist].add(ponto.pista);
  }

  element?.classList.add("examined");

  showInspection({
    quem: ponto.fala?.quem,
    tipo: ponto.fala?.tipo || "inspect",
    texto: ponto.fala?.texto || "",
    camera: ponto.camera
  });
}

function setupHotspots(svg) {
  const pontos = currentScene()?.pontos || [];
  const ns = "http://www.w3.org/2000/svg";

  pontos.forEach(ponto => {
    const target = svg.querySelector(ponto.alvo);

    if (!target) {
      console.warn("Ponto clicável sem alvo no SVG:", ponto.alvo);
      return;
    }

    const host = ponto.marcador === "pai" && target.parentNode
      ? target.parentNode
      : target;

    let box;

    try {
      box = target.getBBox();
    } catch {
      return;
    }

    const pad = ponto.margem ?? 4;
    const mark = document.createElementNS(ns, "rect");

    mark.setAttribute("class", "hotspot-mark");
    mark.setAttribute("x", box.x - pad);
    mark.setAttribute("y", box.y - pad);
    mark.setAttribute("width", box.width + pad * 2);
    mark.setAttribute("height", box.height + pad * 2);
    mark.setAttribute("vector-effect", "non-scaling-stroke");
    host.appendChild(mark);

    const trigger = host;

    trigger.classList.add("hotspot");
    trigger.setAttribute("tabindex", "0");
    trigger.setAttribute("role", "button");
    trigger.setAttribute("aria-label", ponto.rotulo || ponto.id);
    trigger.dataset.hotspot = ponto.id;

    if (ponto.pista && cluesFound[protagonist].has(ponto.pista)) {
      trigger.classList.add("examined");
    }

    trigger.addEventListener("click", event => {
      event.stopPropagation();

      // Clique de mouse: devolve o foco para Enter/Espaço avançarem a cena.
      if (event.detail > 0) trigger.blur();

      inspectHotspot(ponto, trigger);
    });

    trigger.addEventListener("keydown", event => {
      // Com este ponto já aberto, Enter/Espaço voltam à cena (tratados globalmente).
      if (inspecting === ponto) return;

      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        inspectHotspot(ponto, trigger);
      }
    });
  });
}

async function loadIncidentSvg() {
  if (screen !== 7) return;

  const container = document.getElementById("vn-svg-container");
  if (!container) return;

  const svgFile = incidentScenes[protagonist]?.arte ||
    (protagonist === "ALEX"
      ? "alex-pondering.svg"
      : "eduardo-pondering.svg");

  try {
    const response = await fetch(`./${svgFile}`, {
      cache: "default"
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const source = await response.text();

    const parsed = new DOMParser().parseFromString(
      source,
      "image/svg+xml"
    );

    if (parsed.querySelector("parsererror")) {
      throw new Error("SVG inválido");
    }

    const svg = document.importNode(
      parsed.documentElement,
      true
    );

    svg.removeAttribute("width");
    svg.removeAttribute("height");
    svg.setAttribute(
      "preserveAspectRatio",
      "xMidYMid slice"
    );

    svg.classList.add(
      `vn-art-${protagonist.toLowerCase()}`
    );

    // Recorte opcional da arte para a cena ("recorte": "x y largura altura").
    const recorte = currentScene()?.recorte;

    if (recorte) {
      svg.setAttribute("viewBox", recorte);
    }

    container.replaceChildren(svg);

    applyCamera(
      currentSequence()[dialogueStep]?.camera ||
        currentScene()?.camera_inicial,
      { instant: true }
    );

    setupHotspots(svg);
  } catch (error) {
    console.error(
      "Falha ao carregar SVG do incidente:",
      error
    );
  }
}

async function loadHierarchyBuilding() {
  if (screen !== 6) return;

  const host = document.getElementById(
    "hierarchy-building"
  );

  if (!host) return;

  try {
    const source = preload.svgText ?? await (async () => {
      const response = await fetch("./novabank-opening.svg", { cache: "force-cache" });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      return response.text();
    })();

    const parsed = new DOMParser().parseFromString(
      source,
      "image/svg+xml"
    );

    if (parsed.querySelector("parsererror")) {
      throw new Error("SVG inválido");
    }

    const building = parsed.querySelector(
      "#building-main"
    );

    if (!building) {
      throw new Error(
        "Camada #building-main ausente"
      );
    }

    const namespace = "http://www.w3.org/2000/svg";

    const svg = document.createElementNS(
      namespace,
      "svg"
    );

    svg.setAttribute(
      "viewBox",
      "70 -118 500 994"
    );

    svg.setAttribute(
      "preserveAspectRatio",
      "xMidYMid meet"
    );

    svg.setAttribute(
      "focusable",
      "false"
    );

    svg.classList.add(
      "hierarchy-building-svg"
    );

    const sourceStyle = parsed.querySelector(
      "svg > style"
    );

    const sourceDefs = parsed.querySelector(
      "svg > defs"
    );

    if (sourceStyle) {
      svg.appendChild(
        document.importNode(sourceStyle, true)
      );
    }

    if (sourceDefs) {
      svg.appendChild(
        document.importNode(sourceDefs, true)
      );
    }

    svg.appendChild(
      document.importNode(building, true)
    );

    // Usa somente a arte estática da torre.
    svg.querySelectorAll(
      "animate, animateTransform, animateMotion, set"
    ).forEach(node => node.remove());

    host.replaceChildren(svg);
  } catch (error) {
    console.warn(
      "NovaBank: silhueta da hierarquia indisponível",
      error
    );

    host.dataset.buildingFault = "true";
  }
}

function render() {
  stopTypewriter();
  clearReveal();

  stage.className = `stage s${screen}`;
  viewport.innerHTML = views[screen]();
  viewport.scrollTop = 0;

  renderFooter();
  bind();

  if (screen === 6) {
    loadHierarchyBuilding();
  }

  if (screen === 9) {
    startReveal();
  }

  if (screen === 7) {
    inspecting = null;
    loadIncidentSvg();
    startTypewriter();

    if (dialogueStep === 0) {
      sounds.alert();
    }
  }
}

function renderFooter() {
  footer.hidden = screen <= 2;

  if (footer.hidden) return;

  const enterActionAttr = screen === 7
    ? "data-vn-footer-next"
    : "data-next";

  const step = screen - 2;
  const total = 10;
  const speaker = muted
    ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6h3l4-3v10l-4-3H2z"/><path d="M11 6l4 4M15 6l-4 4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>'
    : '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6h3l4-3v10l-4-3H2z"/><path d="M11 5.5q2 2.5 0 5M13 3.5q3.5 4.5 0 9" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';

  footer.innerHTML = `
    <div class="tb-left">
      <button class="tb-start" data-menu aria-label="Menu">
        <i class="tb-logo" aria-hidden="true"></i><span>MENU</span>
      </button>
      <button class="tb-back" data-prev aria-label="Voltar">
        <b aria-hidden="true">‹</b><span>VOLTAR</span>
      </button>
    </div>

    <div class="tb-task" aria-label="Etapa ${step} de ${total}">
      <b>${String(step).padStart(2, "0")}</b>
      <span>${labels[screen]}</span>
      <div class="progress">
        ${Array.from({ length: total }, (_, i) => `<i class="${i < step ? "on" : ""}"></i>`).join("")}
      </div>
    </div>

    <div class="tb-tray">
      <button class="tb-sound ${muted ? "off" : ""}" data-sound aria-label="${muted ? "Som desligado" : "Som ligado"}">
        ${speaker}<span>${muted ? "SOM OFF" : "SOM ON"}</span>
      </button>
      <button class="tb-next ${nextButtonState().wait ? "wait" : ""}" ${enterActionAttr}>
        <span>${nextButtonState().label}</span>
        ${isTouchDevice ? "" : "<kbd>ENTER</kbd>"}
        <b aria-hidden="true">▸</b>
      </button>
    </div>
  `;
}

// Ligações do rodapé ficam separadas: o rodapé é redesenhado sozinho
// (ex.: botão de som) sem religar a tela e duplicar cliques.
function bindFooter() {
  footer
    .querySelectorAll("[data-menu]")
    .forEach(button => {
      button.addEventListener("click", () => {
        sounds.click();
        goMenu();
      });
    });

  footer
    .querySelectorAll("[data-prev]")
    .forEach(button => {
      button.addEventListener("click", () => {
        sounds.click();
        previous();
      });
    });

  footer
    .querySelectorAll("[data-next]")
    .forEach(button => {
      button.addEventListener("click", () => {
        sounds.advance();
        next();
      });
    });

  footer
    .querySelectorAll("[data-vn-footer-next]")
    .forEach(button => {
      button.addEventListener(
        "click",
        advanceDialogue
      );
    });

  footer
    .querySelector("[data-sound]")
    ?.addEventListener("click", () => {
      muted = !muted;

      if (muted) {
        pararSomRua();

        somRising.pause();
        somTitle.pause();
        somRachadura.pause();
      } else {
        sounds.click();
      }

      renderFooter();
      bindFooter();
    });

}

function bind() {
  viewport
    .querySelector(".start-screen")
    ?.addEventListener("click", () => {
      if (!preload.ready) return;

      prepareMobileSession();
      unlockAudio([somRua, somRachadura, somRising, somTitle]);

      sounds.advance();
      setScreen(1);
    });

  const menuButtons = viewport.querySelectorAll(
    ".menu nav button"
  );

  menuButtons.forEach((button, index) => {
    button.addEventListener("mouseenter", () => {
      menuSelected = index;

      menuButtons.forEach((currentButton, currentIndex) => {
        const isSelected = currentIndex === menuSelected;

        currentButton.classList.toggle(
          "primary",
          isSelected
        );

        const indicator = currentButton.querySelector("b");

        if (indicator) {
          indicator.textContent = isSelected ? "▶" : "·";
        }
      });
    });

    button.addEventListener("click", () => {
      sounds.click();
      setScreen(Number(button.dataset.target));
    });
  });

  viewport
    .querySelectorAll("[data-protagonist]")
    .forEach(button => {
      button.addEventListener("click", () => {
        // Segundo clique no protagonista já selecionado confirma.
        if (protagonist === button.dataset.protagonist) {
          sounds.advance();
          next();
          return;
        }

        sounds.click();

        protagonist = button.dataset.protagonist;
        dialogueStep = 0;

        render();
      });
    });

  viewport
    .querySelectorAll("[data-choice]")
    .forEach(button => {
      button.addEventListener("click", () => {
        // Segundo clique na opção já selecionada confirma.
        if (selected === Number(button.dataset.choice)) {
          sounds.advance();
          next();
          return;
        }

        sounds.click();

        selected = Number(button.dataset.choice);

        render();
      });
    });

  bindFooter();

  viewport
    .querySelectorAll("[data-menu]")
    .forEach(button => {
      button.addEventListener("click", () => {
        sounds.click();
        goMenu();
      });
    });

  // Encerramento: 1º clique destaca; clique no destacado joga/encerra.
  viewport
    .querySelectorAll("[data-ending-pick]")
    .forEach(button => {
      button.addEventListener("click", () => {
        const pick = button.dataset.endingPick;

        if (pick === "END" || pick === endingPick) {
          sounds.advance();
          endingPick = pick;
          endingAction();
          return;
        }

        sounds.click();
        endingPick = pick;
        render();
      });
    });

  viewport
    .querySelector(".studio-link")
    ?.addEventListener("click", () => track("dv_link_estudio"));

  viewport
    .querySelectorAll("[data-next]")
    .forEach(button => {
      button.addEventListener("click", () => {
        sounds.advance();
        next();
      });
    });

  viewport
    .querySelector("[data-vn-next]")
    ?.addEventListener(
      "click",
      advanceDialogue
    );

  if (screen === 1) {
    startOpening();
  }
}

function setScreen(value) {
  if (screen === 1 && value !== 1) {
    stopOpening();
  }

  if (value === 9) markPlayed(protagonist);
  if (value === 11) endingPick = defaultEndingPick();

  screen = value;

  track("dv_tela", {
    dv_tela: labels[value],
    dv_numero: value,
    dv_protagonista: protagonist
  });

  if (screen !== 1) {
    openingReady = false;
  }

  render();
}

function goMenu() {
  dialogueStep = 0;
  setScreen(2);
}

function back() {
  if (screen === 7) {
    dialogueStep = 0;
  }

  if (screen > 2) {
    goMenu();
  } else {
    setScreen(Math.max(0, screen - 1));
  }
}

// Volta uma etapa (no diálogo, volta uma fala).
function previous() {
  if (screen === 7 && dialogueStep > 0) {
    dialogueStep -= 1;
    render();
    return;
  }

  if (screen <= 3) {
    goMenu();
    return;
  }

  setScreen(screen - 1);
}

function next() {
  if (screen === 1) {
    if (openingReady) {
      goMenu();
    }

    return;
  }

  if (screen === 8) {
    decision =
      choicesByCharacter[protagonist][selected].key;

    track("dv_decisao", { dv_protagonista: protagonist, dv_decisao: decision });
  }

  // Encerramento: joga com o outro lado ou encerra (vai ao criador).
  if (screen === 11) {
    endingAction();
    return;
  }

  // Criador é a última tela.
  if (screen === 12) {
    goMenu();
    return;
  }

  setScreen(Math.min(12, screen + 1));
}

async function loadOpeningSvg(host) {
  // 1ª vez: usa a fachada já pré-renderizada na tela inicial.
  if (preload.svgNode) {
    const svg = preload.svgNode;
    preload.svgNode = null;
    host.replaceChildren(svg);
    return svg;
  }

  // Depois: reaproveita o texto já baixado (ou baixa, se o preload falhou).
  const source = preload.svgText ?? await (async () => {
    const response = await fetch("./novabank-opening.svg", { cache: "no-cache" });

    if (!response.ok) {
      throw new Error(`SVG HTTP ${response.status}`);
    }

    return response.text();
  })();

  const svg = parseOpeningSvg(source);
  host.replaceChildren(svg);

  return svg;
}

async function startOpening() {
  stopOpening();

  openingReady = false;

  const loadToken = openingLoadToken;
  const art = document.querySelector("#opening-art");
  const root = document.querySelector(".cinematic-opening");
  const status = document.querySelector(
    "[data-opening-status]"
  );

  const later = (action, delay) => {
    openingTimers.push(
      setTimeout(action, delay)
    );
  };

  root.dataset.openingPhase = "loading";

  try {
    const svg = await loadOpeningSvg(art);

    if (
      loadToken !== openingLoadToken ||
      screen !== 1
    ) {
      return;
    }

    status.textContent = "CONEXÃO ESTABELECIDA";
    root.dataset.openingPlaying = "true";
    root.dataset.openingPhase = "street";

    const get = id => svg.querySelector(`#${id}`);

    peopleClock?.stop();
    peopleClock = svg.__peopleClock || null;
    peopleClock?.setRate(1);
    peopleClock?.start();

    const peopleCfg = Object.assign(
      { desacelerar_ms: 1800, velocidade_no_zoom: 0.15, parar_no_estalo: true, parar_ms: 220 },
      abertura_pessoas
    );

    const missing = openingIds.filter(
      id => !get(id)
    );

    if (missing.length) {
      console.warn(
        "NovaBank SVG: IDs ausentes",
        missing
      );

      root.dataset.openingFault =
        "camadas-ausentes";

      status.textContent =
        missing.length === 1
          ? "1 CAMADA INDISPONÍVEL"
          : `${missing.length} CAMADAS INDISPONÍVEIS`;
    }

    const phase = value => {
      root.dataset.openingPhase = value;
    };

    const at = (
      delay,
      value,
      action = () => {}
    ) => {
      later(() => {
        phase(value);
        action();
      }, delay);
    };

    const begin = id => {
      const animation = get(id);

      if (animation) {
        openingSmil.push(animation);
      }

      animation?.beginElement?.();
    };

    const animate = (
      id,
      keyframes,
      options
    ) => {
      const element = get(id);

      if (!element) return null;

      const animation = element.animate(
        keyframes,
        options
      );

      if (animation) {
        openingAnimations.push(animation);
      }

      return animation;
    };

    [
      "window-sequence-01",
      "window-sequence-02",
      "window-sequence-03",
      "window-sequence-final",
      "window-final-glow",
      "novabank-sign-crack"
    ].forEach(id => {
      const element = get(id);

      if (element) {
        element.style.opacity = "0";
      }
    });

    [
      "opening-zoom-translate",
      "opening-zoom-in"
    ].forEach(id => {
      get(id)?.setAttribute("dur", "2.5s");
    });

    get("camera-rise")?.setAttribute(
      "keyTimes",
      "0;0.01;0.94;1"
    );

    at(
      openingTimeline.traffic,
      "street-motion",
      () => {
        begin("car-pass");
        begin("secondary-car-pass");
        tocarRua();
      }
    );

    // Pedestres: cada pessoa tem ciclo de caminhada próprio em SMIL
    // (quadril, joelho, ombro, cotovelo) e deslocamento casado com a passada.
    // Eles já caminham desde que o SVG entra na página; deslizá-los por
    // aqui faria os pés escorregarem.
    at(
      openingTimeline.people,
      "street-motion"
    );

    at(
      openingTimeline.streetLead,
      "street-to-zoom"
    );

    at(
      openingTimeline.zoom,
      "zoom",
      () => {
        begin("opening-zoom-translate");
        begin("opening-zoom-in");

        // Pessoas desaceleram bastante a partir do zoom.
        peopleClock?.setRate(peopleCfg.velocidade_no_zoom, peopleCfg.desacelerar_ms);
      }
    );

    at(
      openingTimeline.sign,
      "sign",
      () => {
        animate(
          "novabank-name-flicker-target",
          [
            { opacity: 1 },
            { opacity: 0.28 },
            { opacity: 1 },
            { opacity: 0.48 },
            { opacity: 1 }
          ],
          {
            duration: 520,
            easing: "steps(1,end)"
          }
        );

        animate(
          "novabank-sign-light",
          [
            { opacity: 0.14 },
            { opacity: 0.88 },
            { opacity: 0.08 },
            { opacity: 0.7 },
            { opacity: 0.14 }
          ],
          {
            duration: 520,
            easing: "steps(1,end)"
          }
        );

        animate(
          "novabank-sign-crack",
          [
            { opacity: 0 },
            {
              opacity: 0,
              offset: 0.36
            },
            { opacity: 1 }
          ],
          {
            duration: 520,
            fill: "forwards",
            easing: "steps(2,end)"
          }
        );

        later(() => {
          pararSomRua();
          tocarRachadura();

          // No estalo da rachadura, as pessoas param.
          if (peopleCfg.parar_no_estalo) {
            peopleClock?.setRate(0, peopleCfg.parar_ms);
          }
        }, 190);
      }
    );

    at(
      openingTimeline.rise,
      "rise",
      () => {
        begin("camera-rise");
        tocarRising();

        animate(
          "sky-evening-transition",
          [
            { opacity: 0.18 },
            { opacity: 1 }
          ],
          {
            duration: 17800,
            fill: "forwards",
            easing: "ease-in-out"
          }
        );

        animate(
          "sky-night-overlay",
          [
            { opacity: 0 },
            { opacity: 0.12 },
            { opacity: 1 }
          ],
          {
            duration: 18200,
            fill: "forwards",
            easing: "ease-in"
          }
        );

        animate(
          "building-dark-overlay",
          [
            { opacity: 0.32 },
            { opacity: 0.55 },
            { opacity: 1 }
          ],
          {
            duration: 18000,
            fill: "forwards",
            easing: "ease-in"
          }
        );

        animate(
          "windows-middle-lit",
          [
            { opacity: 1 },
            { opacity: 0.65 },
            { opacity: 0 }
          ],
          {
            duration: 15000,
            fill: "forwards",
            easing: "ease-in"
          }
        );

        animate(
          "windows-lit",
          [
            { opacity: 1 },
            { opacity: 0.35 }
          ],
          {
            duration: 16000,
            fill: "forwards",
            easing: "ease-in"
          }
        );
      }
    );

    at(
      openingTimeline.light01,
      "light-01",
      () => {
        animate(
          "window-sequence-01",
          [
            { opacity: 0 },
            {
              opacity: 1,
              offset: 0.22
            },
            {
              opacity: 1,
              offset: 0.7
            },
            { opacity: 0 }
          ],
          {
            duration: 1400,
            fill: "forwards",
            easing: "ease-in-out"
          }
        );
      }
    );

    at(
      openingTimeline.light02,
      "light-02",
      () => {
        animate(
          "window-sequence-02",
          [
            { opacity: 0 },
            {
              opacity: 1,
              offset: 0.22
            },
            {
              opacity: 1,
              offset: 0.7
            },
            { opacity: 0 }
          ],
          {
            duration: 1400,
            fill: "forwards",
            easing: "ease-in-out"
          }
        );
      }
    );

    at(
      openingTimeline.light03,
      "light-03",
      () => {
        animate(
          "window-sequence-03",
          [
            { opacity: 0 },
            {
              opacity: 1,
              offset: 0.22
            },
            {
              opacity: 1,
              offset: 0.7
            },
            { opacity: 0 }
          ],
          {
            duration: 1500,
            fill: "forwards",
            easing: "ease-in-out"
          }
        );
      }
    );

    at(
      openingTimeline.finalLight,
      "final-light",
      () => {
        animate(
          "window-sequence-final",
          [
            { opacity: 0 },
            { opacity: 1 }
          ],
          {
            duration: 800,
            fill: "forwards",
            easing: "ease-out"
          }
        );

        animate(
          "window-final-glow",
          [
            { opacity: 0 },
            {
              opacity: 0.95,
              offset: 0.55
            },
            { opacity: 0.72 }
          ],
          {
            duration: 1400,
            fill: "forwards",
            easing: "ease-out"
          }
        );
      }
    );

    at(
      openingTimeline.title,
      "title-reveal",
      tocarTitle
    );

    at(
      openingTimeline.complete,
      "complete",
      unlockOpening
    );
  } catch (error) {
    if (
      loadToken !== openingLoadToken ||
      screen !== 1
    ) {
      return;
    }

    console.error(
      "NovaBank SVG: falha de carregamento",
      error
    );

    root.dataset.openingFault =
      "svg-nao-carregado";

    root.dataset.openingPlaying = "true";
    root.dataset.openingPhase = "fallback";

    status.textContent =
      "FALHA AO CARREGAR SVG";

    unlockOpening();
  }
}

function unlockOpening() {
  openingReady = true;

  const root = document.querySelector(
    ".cinematic-opening"
  );

  const button = document.querySelector(
    ".opening-skip"
  );

  if (root) {
    root.dataset.openingReady = "true";

    // No toque, qualquer ponto da tela também leva ao menu quando liberado
    // (garantia caso o botão fique atrás de uma barra do sistema).
    if (isTouchDevice) {
      root.addEventListener("click", event => {
        if (event.target.closest(".opening-skip")) return;
        goMenu();
      }, { once: true });
    }
  }

  if (button) {
    button.disabled = false;
    button.classList.add("ready");
    syncAppHeight();

    button.addEventListener(
      "click",
      goMenu,
      {
        once: true
      }
    );
  }
}

window.addEventListener("keydown", event => {
  // Link focado (ex.: página do estúdio): Enter abre o link e não avança a tela.
  if (event.key === "Enter" && event.target.closest?.("a[href]")) return;

  if (
    [
      "ArrowDown",
      "ArrowUp",
      "ArrowLeft",
      "ArrowRight",
      "Enter",
      " ",
      "Backspace",
      "Escape"
    ].includes(event.key)
  ) {
    event.preventDefault();
  }

  if (screen === 0) {
    if (!preload.ready) return;

    sounds.advance();
    setScreen(1);
    return;
  }

  // Encerramento: setas trocam o destaque; Enter/Espaço executa.
  if (screen === 11) {
    if (["ArrowRight", "ArrowDown"].includes(event.key)) { cycleEndingPick(1); return; }
    if (["ArrowLeft", "ArrowUp"].includes(event.key)) { cycleEndingPick(-1); return; }
    if (["Enter", " "].includes(event.key)) { sounds.advance(); endingAction(); return; }
  }

  // Consequência em revelação: Enter/Espaço/→ mostram tudo de uma vez.
  if (
    screen === 9 &&
    revealRunning &&
    ["Enter", " ", "ArrowRight"].includes(event.key)
  ) {
    finishReveal();
    return;
  }

  if (
    screen === 7 &&
    (
      event.key === " " ||
      event.key === "Enter"
    )
  ) {
    advanceDialogue();
    return;
  }

  if (
    screen === 2 &&
    (
      event.key === "ArrowDown" ||
      event.key === "ArrowRight"
    )
  ) {
    sounds.click();

    menuSelected =
      (menuSelected + 1) %
      menuItems.length;

    render();
    return;
  }

  if (
    screen === 2 &&
    (
      event.key === "ArrowUp" ||
      event.key === "ArrowLeft"
    )
  ) {
    sounds.click();

    menuSelected =
      (
        menuSelected +
        menuItems.length -
        1
      ) %
      menuItems.length;

    render();
    return;
  }

  if (
    screen === 2 &&
    (
      event.key === "Enter" ||
      event.key === " "
    )
  ) {
    sounds.advance();

    setScreen(
      menuItems[menuSelected].target
    );

    return;
  }

  if (
    screen === 4 &&
    (
      event.key === "ArrowDown" ||
      event.key === "ArrowRight" ||
      event.key === "ArrowUp" ||
      event.key === "ArrowLeft"
    )
  ) {
    sounds.click();

    protagonist =
      protagonist === "ALEX"
        ? "EDUARDO"
        : "ALEX";

    dialogueStep = 0;

    render();
    return;
  }

  if (
    screen === 8 &&
    (
      event.key === "ArrowDown" ||
      event.key === "ArrowRight"
    )
  ) {
    sounds.click();

    selected =
      (selected + 1) %
      choicesByCharacter[protagonist].length;

    render();
    return;
  }

  if (
    screen === 8 &&
    (
      event.key === "ArrowUp" ||
      event.key === "ArrowLeft"
    )
  ) {
    sounds.click();

    selected =
      (
        selected +
        choicesByCharacter[protagonist].length -
        1
      ) %
      choicesByCharacter[protagonist].length;

    render();
    return;
  }

  if (
    event.key === "Enter" ||
    event.key === " " ||
    event.key === "ArrowRight"
  ) {
    sounds.advance();
    next();
  }

  if (
    event.key === "Backspace" ||
    event.key === "ArrowLeft"
  ) {
    sounds.click();
    back();
  }

  if (
    event.key === "Escape" ||
    event.key.toLowerCase() === "m"
  ) {
    sounds.click();
    goMenu();
  }

  if (event.key.toLowerCase() === "s") {
    muted = !muted;

    if (muted) {
      pararSomRua();

      somRising.pause();
      somRachadura.pause();
      somTitle.pause();
    } else {
      sounds.click();
    }

    renderFooter();
    bindFooter();
  }
});

loadContent()
  .then(() => {
    render();
    startPreload();
  })
  .catch(error => {
    console.error("Data Valley: falha ao carregar ./data", error);

    viewport.innerHTML = `
      <div class="center">
        <p class="eye">FALHA AO CARREGAR CONTEÚDO</p>
        <p class="opening">
          Abra o projeto por um servidor local (http://),
          não direto pelo arquivo.
        </p>
      </div>
    `;
  });
