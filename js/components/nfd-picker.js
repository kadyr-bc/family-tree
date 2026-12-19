// Shared NFD-normalized member search picker
import {
  normalizeSearchText,
  formatMemberFullName,
  escapeHtml,
  formatGenerationLabel,
  formatPartialDate,
} from "../core/format.js";

  let _nfdPickerCounter = 0;

  function _memberDisplayName(m) {
    const full = formatMemberFullName(m);
    return full || `Member #${m && m.id !== undefined ? m.id : "?"}`;
  }

  function createNfdMemberIndex(members) {
    const list = Array.isArray(members) ? members : [];
    const entries = [];
    const byId = new Map();

    list.forEach((m) => {
      if (!m || m.id === undefined || m.id === null) return;
      const numericId = Number(m.id);
      const idKey = Number.isFinite(numericId) ? numericId : String(m.id);
      const fullName = _memberDisplayName(m);
      const nickname = String(m.nickname || "").trim();
      const normFullName = normalizeSearchText(fullName);
      const normNickname = normalizeSearchText(nickname);
      const genLabel = formatGenerationLabel(m.generation, m.gender, true);
      const birthFmt = formatPartialDate(m.birth_date);
      const normSearch = `${normFullName} ${normNickname} #${m.id} ${String(m.id)}`.trim();

      const entry = {
        member: m,
        id: idKey,
        fullName,
        nickname,
        genLabel,
        birthFmt,
        normFullName,
        normNickname,
        normSearch,
      };
      entries.push(entry);
      byId.set(idKey, entry);
      byId.set(String(m.id), entry);
    });

    return { entries, byId };
  }

  function queryNfdMembers(indexOrMembers, rawQuery, maxResults = 25) {
    const q = String(rawQuery || "").trim();
    if (!q) return [];

    const index =
      indexOrMembers && Array.isArray(indexOrMembers.entries) && indexOrMembers.byId instanceof Map
        ? indexOrMembers
        : createNfdMemberIndex(indexOrMembers);

    const limitNum = Number(maxResults);
    const limit = Number.isFinite(limitNum) && limitNum > 0 ? Math.floor(limitNum) : 25;

    const idMatch = q.match(/#(\d+)\)?$/);
    if (idMatch) {
      const targetId = parseInt(idMatch[1], 10);
      const exactById = index.byId.get(targetId);
      if (exactById) {
        return [exactById.member];
      }
    }

    const normQ = normalizeSearchText(q);
    if (!normQ) return [];

    const exact = [];
    const prefix = [];
    const partial = [];
    const seen = new Set();

    for (let i = 0; i < index.entries.length; i++) {
      const entry = index.entries[i];
      if (entry.normFullName === normQ || (entry.normNickname && entry.normNickname === normQ)) {
        exact.push(entry.member);
        seen.add(entry.id);
      }
    }

    for (let i = 0; i < index.entries.length && exact.length + prefix.length < limit; i++) {
      const entry = index.entries[i];
      if (seen.has(entry.id)) continue;
      if (entry.normFullName.startsWith(normQ) || (entry.normNickname && entry.normNickname.startsWith(normQ))) {
        prefix.push(entry.member);
        seen.add(entry.id);
      }
    }

    for (let i = 0; i < index.entries.length && exact.length + prefix.length + partial.length < limit; i++) {
      const entry = index.entries[i];
      if (seen.has(entry.id)) continue;
      if (entry.normSearch.includes(normQ)) {
        partial.push(entry.member);
        seen.add(entry.id);
      }
    }

    return exact.concat(prefix, partial).slice(0, limit);
  }

  function attachNfdMemberPicker({
    inputEl,
    clearBtnEl = null,
    members = [],
    onSelect = null,
    onNoMatch = null,
    onClear = null,
    maxResults = 25,
  }) {
    if (!inputEl || typeof document === "undefined") {
      return { destroy() { }, close() { }, setMembers() { } };
    }

    let index = createNfdMemberIndex(members);
    let currentResults = [];
    let activeIdx = -1;
    let isOpen = false;
    const limit = Number.isFinite(Number(maxResults)) && Number(maxResults) > 0 ? Math.floor(Number(maxResults)) : 25;

    _nfdPickerCounter += 1;
    const listboxId = `nfd-picker-listbox-${_nfdPickerCounter}`;

    const host = inputEl.parentElement || document.body;
    const listboxEl = document.createElement("div");
    listboxEl.id = listboxId;
    listboxEl.className = "nfd-picker-listbox";
    listboxEl.setAttribute("role", "listbox");
    listboxEl.setAttribute("aria-label", "Matching family members");
    listboxEl.hidden = true;
    host.appendChild(listboxEl);

    inputEl.setAttribute("role", "combobox");
    inputEl.setAttribute("aria-autocomplete", "list");
    inputEl.setAttribute("aria-expanded", "false");
    inputEl.setAttribute("aria-controls", listboxId);
    inputEl.setAttribute("autocomplete", "off");

    function syncClearBtn() {
      if (!clearBtnEl) return;
      const hasValue = Boolean(inputEl.value && inputEl.value.length > 0);
      clearBtnEl.classList.toggle("visible", hasValue);
    }

    function updateActiveOption(nextIdx) {
      activeIdx = nextIdx;
      const options = listboxEl.querySelectorAll(".nfd-picker-option");
      options.forEach((optEl, idx) => {
        const selected = idx === activeIdx;
        optEl.setAttribute("aria-selected", selected ? "true" : "false");
        if (selected) {
          inputEl.setAttribute("aria-activedescendant", optEl.id);
          if (typeof optEl.scrollIntoView === "function") {
            optEl.scrollIntoView({ block: "nearest" });
          }
        }
      });
      if (activeIdx < 0) {
        inputEl.removeAttribute("aria-activedescendant");
      }
    }

    function close() {
      isOpen = false;
      activeIdx = -1;
      listboxEl.hidden = true;
      inputEl.setAttribute("aria-expanded", "false");
      inputEl.removeAttribute("aria-activedescendant");
    }

    function renderSuggestions() {
      const q = inputEl.value.trim();
      if (!q) {
        currentResults = [];
        listboxEl.innerHTML = "";
        close();
        return;
      }

      currentResults = queryNfdMembers(index, q, limit);
      if (currentResults.length === 0) {
        listboxEl.innerHTML = `<div class="nfd-picker-empty" role="status">No matching members</div>`;
        activeIdx = -1;
        inputEl.removeAttribute("aria-activedescendant");
      } else {
        listboxEl.innerHTML = currentResults
          .map((m, idx) => {
            const entry = index.byId.get(Number(m.id)) || index.byId.get(String(m.id));
            const fullName = entry ? entry.fullName : _memberDisplayName(m);
            const nick = m.nickname ? ` "${m.nickname}"` : "";
            const genStr = entry ? entry.genLabel : formatGenerationLabel(m.generation, m.gender, true);
            const birthFmt = entry ? entry.birthFmt : formatPartialDate(m.birth_date);
            const metaParts = [genStr, birthFmt ? `b. ${birthFmt}` : "", `#${m.id}`].filter(Boolean);
            return `
              <button
                type="button"
                class="nfd-picker-option"
                role="option"
                id="${escapeHtml(listboxId)}-opt-${idx}"
                data-index="${idx}"
                data-member-id="${escapeHtml(m.id)}"
                aria-selected="false"
              >
                <span class="nfd-picker-name">${escapeHtml(fullName)}${nick ? `<span class="nfd-picker-nick">${escapeHtml(nick)}</span>` : ""}</span>
                <span class="nfd-picker-meta">${escapeHtml(metaParts.join(" · "))}</span>
              </button>
            `;
          })
          .join("");
        activeIdx = -1;
        inputEl.removeAttribute("aria-activedescendant");
      }

      isOpen = true;
      listboxEl.hidden = false;
      inputEl.setAttribute("aria-expanded", "true");
    }

    function selectMember(member) {
      if (!member) return;
      inputEl.value = _memberDisplayName(member);
      syncClearBtn();
      close();
      if (typeof onSelect === "function") {
        onSelect(member);
      }
    }

    function onInput() {
      syncClearBtn();
      renderSuggestions();
    }

    function onFocus() {
      if (inputEl.value.trim()) {
        renderSuggestions();
      }
    }

    function onKeydown(e) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (!isOpen && inputEl.value.trim()) renderSuggestions();
        if (currentResults.length === 0) return;
        const nextIdx = activeIdx + 1 >= currentResults.length ? 0 : activeIdx + 1;
        updateActiveOption(nextIdx);
        return;
      }

      if (e.key === "ArrowUp") {
        e.preventDefault();
        if (!isOpen && inputEl.value.trim()) renderSuggestions();
        if (currentResults.length === 0) return;
        const nextIdx = activeIdx <= 0 ? currentResults.length - 1 : activeIdx - 1;
        updateActiveOption(nextIdx);
        return;
      }

      if (e.key === "Escape") {
        if (isOpen) {
          e.preventDefault();
          close();
        }
        return;
      }

      if (e.key === "Enter") {
        e.preventDefault();
        const raw = inputEl.value.trim();
        if (!raw) return;
        if (isOpen && activeIdx >= 0 && currentResults[activeIdx]) {
          selectMember(currentResults[activeIdx]);
          return;
        }
        const matches = currentResults.length > 0 ? currentResults : queryNfdMembers(index, raw, limit);
        if (matches.length > 0) {
          selectMember(matches[0]);
        } else {
          close();
          if (typeof onNoMatch === "function") {
            onNoMatch(raw);
          }
        }
      }
    }

    function onListboxMousedown(e) {
      if (e.target && e.target.closest && e.target.closest(".nfd-picker-option")) {
        e.preventDefault();
      }
    }

    function onListboxClick(e) {
      const optEl = e.target && e.target.closest ? e.target.closest(".nfd-picker-option") : null;
      if (!optEl) return;
      const idx = parseInt(optEl.dataset.index, 10);
      const member = Number.isFinite(idx) ? currentResults[idx] : null;
      if (member) {
        selectMember(member);
      }
    }

    function onDocumentClick(e) {
      if (!isOpen) return;
      if (host.contains(e.target)) return;
      close();
    }

    function onClearClick() {
      inputEl.value = "";
      currentResults = [];
      syncClearBtn();
      close();
      if (typeof onClear === "function") {
        onClear();
      }
      inputEl.focus();
    }

    inputEl.addEventListener("input", onInput);
    inputEl.addEventListener("focus", onFocus);
    inputEl.addEventListener("keydown", onKeydown);
    listboxEl.addEventListener("mousedown", onListboxMousedown);
    listboxEl.addEventListener("click", onListboxClick);
    document.addEventListener("click", onDocumentClick);
    if (clearBtnEl) {
      clearBtnEl.addEventListener("click", onClearClick);
    }
    syncClearBtn();

    return {
      close,
      setMembers(nextMembers) {
        index = createNfdMemberIndex(nextMembers);
        if (isOpen) renderSuggestions();
      },
      destroy() {
        inputEl.removeEventListener("input", onInput);
        inputEl.removeEventListener("focus", onFocus);
        inputEl.removeEventListener("keydown", onKeydown);
        listboxEl.removeEventListener("mousedown", onListboxMousedown);
        listboxEl.removeEventListener("click", onListboxClick);
        document.removeEventListener("click", onDocumentClick);
        if (clearBtnEl) {
          clearBtnEl.removeEventListener("click", onClearClick);
        }
        if (listboxEl.parentNode) {
          listboxEl.parentNode.removeChild(listboxEl);
        }
      },
    };
  }

export {
  createNfdMemberIndex,
  queryNfdMembers,
  attachNfdMemberPicker,
};
