const $ = id => document.getElementById(id);
const columns = ["player_id", "name", "department", "tier", "is_management", "gender", "generation", "xl"];
const departments = ["BCM", "TCSK", "TTKT", "DN"];
const range = n => Array.from({length: n}, (_, i) => String(i + 1));
const groups = [
  ...range(5).map(v => ["tier", v, "Tier " + v]),
  ...departments.map(v => ["department", v, v]),
  ["is_management", "1", "Management"], ["is_management", "0", "Non-management"],
  ["gender", "0", "Female"], ["gender", "1", "Male"],
  ...range(8).map(v => ["generation", v, "Generation " + v]),
  ["xl", "1", "Cute"], ["xl", "0", "XL = 0"],
  ["size", "", "Team size"],
];
const countRule = (field, value, op = "min", count = 1) => ({type: "count", field, value, op, count});
let rules = [
  ...range(5).map(v => countRule("tier", v, "exact")),
  ...departments.map(v => countRule("department", v)),
  countRule("is_management", "1"), countRule("gender", "0"), countRule("generation", "8"), countRule("xl", "1", "min", 2),
];
let players = [];
let draws = [];
let activeDraw = 0;
let busy = false;

function make(tag, content, className) {
  const element = document.createElement(tag);
  if (content !== undefined) element.textContent = content;
  if (className) element.className = className;
  return element;
}

function searchText(value) {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
}

function select(label, options, value, update) {
  const wrapper = make("div", undefined, "search-select");
  const input = make("input");
  const list = make("div", undefined, "search-options");
  list.id = label.replaceAll(" ", "-") + "-options";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", label);
  input.type = "text";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-label", label);
  input.setAttribute("aria-controls", list.id);
  input.setAttribute("aria-autocomplete", "list");

  const playerSearch = options.some(([id]) => id === "");
  if (playerSearch) {
    wrapper.classList.add("player-search");
    input.id = list.id + "-input";
    const caption = make("label", "Player name or ID");
    caption.htmlFor = input.id;
    wrapper.append(caption);
  }
  const placeholder = playerSearch ? "Type a player name" : "Search options";
  const choices = options.filter(([id]) => id !== "").map(([id, name]) => [id, name, searchText(name)]);
  let filtered = [];
  let active = -1;

  function restore() {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    input.value = choices.find(([id]) => id === value)?.[1] || "";
    input.placeholder = placeholder;
  }

  function choose(id) {
    value = id;
    restore();
    input.select();
    update(id);
    invalidate();
  }

  function mark(index, scroll = false) {
    if (active >= 0) list.children[active]?.classList.remove("active");
    active = index;
    const option = list.children[active];
    if (!option || active < 0) {
      input.removeAttribute("aria-activedescendant");
      return;
    }
    option.classList.add("active");
    input.setAttribute("aria-activedescendant", option.id);
    if (scroll) option.scrollIntoView({block: "nearest"});
  }

  function show(query = "") {
    const terms = searchText(query).trim().split(/\s+/).filter(Boolean);
    filtered = choices.filter(([, , searchName]) => terms.every(term => searchName.includes(term)));
    list.replaceChildren(...filtered.map(([id, name], index) => {
      const option = make("div", name, "search-option");
      option.id = list.id + "-" + index;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(id === value));
      option.addEventListener("pointerdown", event => event.preventDefault());
      option.addEventListener("click", () => choose(id));
      return option;
    }));
    active = -1;
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    if (!filtered.length) list.append(make("div", "No matches", "search-empty"));
    mark(filtered.length ? 0 : -1);
  }

  input.addEventListener("focus", () => {
    input.select();
    if (playerSearch) show();
  });
  input.addEventListener("click", () => {
    if (list.hidden) {
      input.select();
      show();
    }
  });
  input.addEventListener("input", () => show(input.value));
  input.addEventListener("blur", restore);
  input.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (list.hidden) {
        show();
        return;
      }
      if (filtered.length) {
        const direction = event.key === "ArrowDown" ? 1 : -1;
        mark((active + direction + filtered.length) % filtered.length, true);
      }
    } else if (event.key === "Enter" && !list.hidden && active >= 0) {
      event.preventDefault();
      choose(filtered[active][0]);
    } else if (event.key === "Escape" && !list.hidden) {
      event.preventDefault();
      restore();
      input.select();
    }
  });
  wrapper.append(input, list);
  restore();
  return wrapper;
}

function status(id, message, error = false) {
  $(id).textContent = message;
  $(id).classList.toggle("error", error);
}

function invalidate() {
  draws = [];
  $("results").hidden = true;
  status("solve-status", "");
  $("solve").disabled = busy || players.length === 0;
}

function renderRules() {
  const fragment = document.createDocumentFragment();
  for (const [index, rule] of rules.entries()) {
    const row = make("div", undefined, rule.type === "count" ? "rule" : rule.type === "apart_group" ? "rule pair group-rule" : "rule pair");
    const label = "Rule " + (index + 1) + " ";
    if (rule.type === "count") {
      const group = select(label + "player group", groups.map(([f, v, name]) => [f + ":" + v, name]), rule.field + ":" + rule.value, value => {
        [rule.field, rule.value] = value.split(":");
      });
      const op = select(label + "comparison", [["exact", "Exactly"], ["min", "At least"], ["max", "At most"]], rule.op, value => { rule.op = value; });
      const count = make("input");
      count.type = "number";
      count.min = "0";
      count.max = "300";
      count.value = rule.count;
      count.setAttribute("aria-label", label + "count");
      count.addEventListener("input", () => { rule.count = count.value; invalidate(); });
      row.append(group, op, count);
    } else {
      const choices = [["", "Type a player name"], ...players.map(p => [p.player_id, p.name + " (" + p.player_id + ")"])];
      if (rule.type === "apart_group") {
        row.append(
          make("span", "Different team from department + generation", "group-caption"),
          select(label + "player", choices, rule.a, value => { rule.a = value; }),
          select(label + "department", departments.map(v => [v, v]), rule.department, value => { rule.department = value; }),
          select(label + "generation", range(8).map(v => [v, "Generation " + v]), rule.generation, value => { rule.generation = value; }),
        );
      } else row.append(
        select(label + "first player", choices, rule.a, value => { rule.a = value; }),
        select(label + "relationship", [["same", "Same team"], ["apart", "Different teams"]], rule.type, value => { rule.type = value; }),
        select(label + "second player", choices, rule.b, value => { rule.b = value; }),
      );
    }
    const remove = make("button", "×", "remove");
    remove.type = "button";
    remove.setAttribute("aria-label", "Remove rule " + (index + 1));
    remove.addEventListener("click", () => {
      rules.splice(index, 1);
      invalidate();
      renderRules();
      ($("rules").children[Math.min(index, rules.length - 1)]?.querySelector("[role=combobox]") || $("add-count")).focus();
    });
    row.append(remove);
    fragment.append(row);
  }
  $("rules").replaceChildren(fragment);
  $("add-pair").disabled = players.length < 2 || busy;
  $("add-group").disabled = !players.length || busy;
}

function updateSize() {
  const low = Math.floor(players.length / 10);
  const high = Math.ceil(players.length / 10);
  $("size-note").textContent = !$("balanced").checked ? "Use count rules to set custom sizes" : !players.length ? "Based on the roster size" :
    (low === high ? low : low + "–" + high) + " players per team";
}

function installRoster(newPlayers, name) {
  players = newPlayers;
  const ids = new Set(players.map(p => p.player_id));
  for (const rule of rules) {
    if (rule.type !== "count") {
      if (!ids.has(rule.a)) rule.a = "";
      if (rule.type !== "apart_group" && !ids.has(rule.b)) rule.b = "";
    }
  }
  status("import-status", players.length + " players · " + name);
  renderRules();
  updateSize();
  invalidate();
}

async function post(path, body) {
  const response = await fetch(path, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "The request failed.");
  return result;
}

function lock(value) {
  busy = value;
  for (const control of document.querySelectorAll("#rules input, #rules button, #balanced, #roster, #demo, #add-count")) {
    control.disabled = value;
  }
  $("add-pair").disabled = value || players.length < 2;
  $("add-group").disabled = value || !players.length;
  $("solve").disabled = value || !players.length;
}

$("roster").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  lock(true);
  status("import-status", "Reading roster…");
  try {
    if (file.size > 5_000_000) throw new Error("Choose a file smaller than 5 MB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const roster = await post("/import", {name: file.name, data: btoa(binary)});
    installRoster(roster.players, file.name);
  } catch (error) {
    status("import-status", error.message + (players.length ? " The previous roster is still loaded." : ""), true);
  } finally {
    event.target.value = "";
    lock(false);
  }
});

$("demo").addEventListener("click", () => {
  const sample = Array.from({length: 90}, (_, i) => ({
    player_id: "P" + (i + 1),
    name: "Player " + (i + 1),
    department: departments[Math.floor(i / 10) % 4],
    tier: i < 50 ? String(Math.floor(i / 10) + 1) : "",
    is_management: i < 10 ? "1" : "0",
    gender: i < 10 || i % 3 === 0 ? "0" : "1",
    generation: i >= 80 ? "8" : String(i % 7 + 1),
    xl: i < 20 ? "1" : "0",
  }));
  installRoster(sample, "Example roster");
});

function download(name, rows) {
  const cell = value => {
    let text = String(value);
    if (/^[\t\r]|^\s*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const csv = rows.map(row => row.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], {type: "text/csv;charset=utf-8"}));
  const link = make("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$("template").addEventListener("click", () => download("roster-template.csv", [columns]));
$("balanced").addEventListener("change", () => { updateSize(); invalidate(); });
for (const [id, create] of [
  ["add-count", () => countRule("department", "BCM")],
  ["add-pair", () => ({type: "same", a: "", b: ""})],
  ["add-group", () => ({type: "apart_group", a: "", department: "BCM", generation: "1"})],
]) {
  $(id).addEventListener("click", () => {
    rules.push(create());
    invalidate();
    renderRules();
    $("rules").lastElementChild.querySelector("[role=combobox]").focus();
  });
}

function renderDraw(index) {
  activeDraw = index;
  [...$("draws").children].forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
  $("teams").replaceChildren(...draws[index].map((indices, team) => {
    const roster = indices.map(i => players[i]);
    const card = make("article", undefined, "team");
    const summary = [
      roster.length + " players",
      roster.filter(p => p.is_management === "1").length + " management",
      roster.filter(p => p.gender === "0").length + " female",
      roster.filter(p => p.generation === "8").length + " gen 8",
      roster.filter(p => p.xl === "1").length + " cute",
    ];
    const list = make("ul");
    for (const p of roster) {
      const item = make("li");
      const labels = p.department ? [p.department] : [];
      if (p.tier) labels.push("Tier " + p.tier);
      if (p.is_management === "1") labels.push("Management");
      if (p.xl === "1") labels.push("Cute");
      item.append(make("span", p.name), make("span", labels.join(" · "), "meta"));
      list.append(item);
    }
    card.append(make("h3", "Team " + (team + 1)), make("p", summary.join(" · ")), list);
    return card;
  }));
}

$("export").addEventListener("click", () => download("tournament-draw-" + (activeDraw + 1) + ".csv", [
  ["team", ...columns],
  ...draws[activeDraw].flatMap((team, i) => team.map(index => [i + 1, ...columns.map(field => players[index][field])])),
]));

$("solve").addEventListener("click", async () => {
  invalidate();
  for (const [index, rule] of rules.entries()) {
    if (rule.type === "count" && (rule.count === "" || !Number.isInteger(Number(rule.count)) || rule.count < 0 || rule.count > 300)) {
      status("solve-status", "Enter a whole number from 0 to 300 for rule " + (index + 1) + ".", true);
      return;
    }
    if (rule.type === "apart_group" && !rule.a) {
      status("solve-status", "Choose a player for rule " + (index + 1) + ".", true);
      return;
    }
    if (["same", "apart"].includes(rule.type) && (!rule.a || !rule.b || rule.a === rule.b)) {
      status("solve-status", "Choose two different players for rule " + (index + 1) + ".", true);
      return;
    }
  }
  const activeRules = [...rules];
  if ($("balanced").checked) activeRules.push(
    countRule("size", "", "min", Math.floor(players.length / 10)),
    countRule("size", "", "max", Math.ceil(players.length / 10)),
  );
  lock(true);
  status("solve-status", "Searching for feasible draws…");
  try {
    const result = await post("/solve", {players, rules: activeRules});
    draws = result.draws;
    if (!draws.length) {
      status("solve-status", result.complete ? "0 feasible draws." : "Time limit reached before a feasible draw was found.", true);
      return;
    }
    const total = result.count.toLocaleString();
    const message = (result.complete ? total : "At least " + total) +
      (result.count === 1 ? " feasible draw." : " feasible draws.");
    const display = result.count > draws.length ? " Showing the first " + draws.length + "." : "";
    const detail = display + (result.complete ? "" : " The search reached its time limit.");
    status("solve-status", message + detail);
    $("result-note").textContent = message + detail;
    $("draws").replaceChildren(...draws.map((_, i) => {
      const button = make("button", "Draw " + (i + 1));
      button.type = "button";
      button.addEventListener("click", () => renderDraw(i));
      return button;
    }));
    renderDraw(0);
    $("results").hidden = false;
    $("results-title").setAttribute("tabindex", "-1");
    $("results-title").focus();
  } catch (error) {
    status("solve-status", error.message, true);
  } finally {
    lock(false);
  }
});

renderRules();
