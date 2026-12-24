import {
  DIMENSIONS,
  groupTracks,
  listDimensionValues,
  splitByCustomRules
} from "/core/grouper.js";
import { groupTracksByGenre } from "/core/genre-mapper.js";
import {
  MAX_SPOTIFY_ADD_BATCH,
  createProposalFromGroups,
  discardProposalGroup,
  mergeProposalGroups,
  removeTrackFromProposalGroup,
  renameProposalGroup
} from "/core/proposal-manager.js";
import {
  MAX_QUICK_SORT_BUCKETS,
  assignCurrentTrack,
  buildProposalFromQuickSort,
  createQuickSortState,
  getCurrentTrackIndex,
  getUnsortedIndices,
  requeueSkipped,
  skipCurrentTrack,
  undoLastAction
} from "/core/quick-sort.js";

const els = {
  setupCard: document.getElementById("setup-card"),
  redirectUriBox: document.getElementById("redirect-uri-box"),
  authErrorBanner: document.getElementById("auth-error-banner"),
  loginCard: document.getElementById("login-card"),
  userControls: document.getElementById("user-controls"),
  userName: document.getElementById("user-name"),
  logoutBtn: document.getElementById("logout-btn"),
  progressCard: document.getElementById("progress-card"),
  progressTitle: document.getElementById("progress-title"),
  progressCount: document.getElementById("progress-count"),
  progressFill: document.getElementById("progress-fill"),
  progressDetail: document.getElementById("progress-detail"),
  pickerCard: document.getElementById("picker-card"),
  cancelPickerBtn: document.getElementById("cancel-picker-btn"),
  reloadPlaylistsBtn: document.getElementById("reload-playlists-btn"),
  playlistFilter: document.getElementById("playlist-filter"),
  playlistList: document.getElementById("playlist-list"),
  workspaceCard: document.getElementById("workspace-card"),
  cachedPlaylistName: document.getElementById("cached-playlist-name"),
  cachedMeta: document.getElementById("cached-meta"),
  refreshBtn: document.getElementById("refresh-btn"),
  switchPlaylistBtn: document.getElementById("switch-playlist-btn"),
  statTracks: document.getElementById("stat-tracks"),
  statUnprocessable: document.getElementById("stat-unprocessable"),
  statIsrc: document.getElementById("stat-isrc"),
  tabTracks: document.getElementById("tab-tracks"),
  tabSplit: document.getElementById("tab-split"),
  tabQuicksort: document.getElementById("tab-quicksort"),
  tabGenres: document.getElementById("tab-genres"),
  tabPreview: document.getElementById("tab-preview"),
  tabPreviewCount: document.getElementById("tab-preview-count"),
  tabUnprocessable: document.getElementById("tab-unprocessable"),
  tabTracksCount: document.getElementById("tab-tracks-count"),
  tabUnprocessableCount: document.getElementById("tab-unprocessable-count"),
  panelTracks: document.getElementById("panel-tracks"),
  panelSplit: document.getElementById("panel-split"),
  panelQuicksort: document.getElementById("panel-quicksort"),
  panelGenres: document.getElementById("panel-genres"),
  panelPreview: document.getElementById("panel-preview"),
  panelUnprocessable: document.getElementById("panel-unprocessable"),
  genresMapPath: document.getElementById("genres-map-path"),
  genresStartBtn: document.getElementById("genres-start-btn"),
  genresStopBtn: document.getElementById("genres-stop-btn"),
  genresReloadBtn: document.getElementById("genres-reload-btn"),
  genresProgressText: document.getElementById("genres-progress-text"),
  genresStatusText: document.getElementById("genres-status-text"),
  genresProgressFill: document.getElementById("genres-progress-fill"),
  genresLevelSelect: document.getElementById("genres-level-select"),
  genresSendPreviewBtn: document.getElementById("genres-send-preview-btn"),
  genresGroupsContainer: document.getElementById("genres-groups-container"),
  qsAddBucketBtn: document.getElementById("qs-add-bucket-btn"),
  qsRequeueBtn: document.getElementById("qs-requeue-btn"),
  qsSendPreviewBtn: document.getElementById("qs-send-preview-btn"),
  qsBucketsBar: document.getElementById("qs-buckets-bar"),
  qsProgressStats: document.getElementById("qs-progress-stats"),
  qsSaveStatus: document.getElementById("qs-save-status"),
  qsProgressFill: document.getElementById("qs-progress-fill"),
  qsSongCard: document.getElementById("qs-song-card"),
  qsSongTitle: document.getElementById("qs-song-title"),
  qsSongArtists: document.getElementById("qs-song-artists"),
  qsSongMeta: document.getElementById("qs-song-meta"),
  qsAssignButtons: document.getElementById("qs-assign-buttons"),
  qsSkipBtn: document.getElementById("qs-skip-btn"),
  qsUndoBtn: document.getElementById("qs-undo-btn"),
  qsDoneCard: document.getElementById("qs-done-card"),
  qsDoneSummary: document.getElementById("qs-done-summary"),
  sendToPreviewBtn: document.getElementById("send-to-preview-btn"),
  previewSelectAllBtn: document.getElementById("preview-select-all-btn"),
  previewSelectNoneBtn: document.getElementById("preview-select-none-btn"),
  mergeNameInput: document.getElementById("merge-name-input"),
  mergeSelectedBtn: document.getElementById("merge-selected-btn"),
  previewEmpty: document.getElementById("preview-empty"),
  previewList: document.getElementById("preview-list"),
  previewConfirmBox: document.getElementById("preview-confirm-box"),
  previewPlanSummary: document.getElementById("preview-plan-summary"),
  previewPlanList: document.getElementById("preview-plan-list"),
  confirmCreateCheckbox: document.getElementById("confirm-create-checkbox"),
  createPlaylistsBtn: document.getElementById("create-playlists-btn"),
  createProgressBox: document.getElementById("create-progress-box"),
  createProgressText: document.getElementById("create-progress-text"),
  creationLogSection: document.getElementById("creation-log-section"),
  creationLogList: document.getElementById("creation-log-list"),
  modeAutoBtn: document.getElementById("mode-auto-btn"),
  modeRulesBtn: document.getElementById("mode-rules-btn"),
  autoControls: document.getElementById("auto-controls"),
  rulesControls: document.getElementById("rules-controls"),
  dimPrimary: document.getElementById("dim-primary"),
  dimSecondary: document.getElementById("dim-secondary"),
  groupOrder: document.getElementById("group-order"),
  addRuleBtn: document.getElementById("add-rule-btn"),
  rulesList: document.getElementById("rules-list"),
  duplicatesBanner: document.getElementById("duplicates-banner"),
  splitSummary: document.getElementById("split-summary"),
  groupsContainer: document.getElementById("groups-container"),
  trackFilter: document.getElementById("track-filter"),
  tracksTbody: document.getElementById("tracks-tbody"),
  tracksShowing: document.getElementById("tracks-showing"),
  unprocessableEmpty: document.getElementById("unprocessable-empty"),
  unprocessableTable: document.getElementById("unprocessable-table"),
  unprocessableTbody: document.getElementById("unprocessable-tbody")
};

let state = {
  status: null,
  playlists: [],
  cache: null,
  splitMode: "auto",
  expandedGroups: new Set(),
  customRules: [],
  lastSplitGroups: [],
  proposal: [],
  selectedMergeIds: new Set(),
  expandedPreviewIds: new Set(),
  creationLog: { entries: {} },
  quickSort: null,
  activeTab: "tracks",
  genreStatus: null,
  genrePollTimer: null,
  expandedGenreGroups: new Set(),
  lastGenreGroups: []
};

function showOnly(sectionNames) {
  const all = [
    els.setupCard,
    els.loginCard,
    els.progressCard,
    els.pickerCard,
    els.workspaceCard
  ];
  for (const el of all) {
    el.classList.toggle("hidden", !sectionNames.includes(el));
  }
}

function formatDuration(ms) {
  const totalSec = Math.floor((ms || 0) / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = String(totalSec % 60).padStart(2, "0");
  return `${min}:${sec}`;
}

function formatDate(iso) {
  if (!iso) return "—";
  return iso.slice(0, 10);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderPlaylists() {
  const q = els.playlistFilter.value.trim().toLowerCase();
  const filtered = state.playlists.filter((p) =>
    p.name.toLowerCase().includes(q)
  );

  if (filtered.length === 0) {
    els.playlistList.innerHTML = `<p class="muted small">No owned playlists match "${escapeHtml(q)}".</p>`;
    return;
  }

  els.playlistList.innerHTML = "";
  for (const pl of filtered) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "playlist-item";
    btn.innerHTML = `
      <div>
        <div class="playlist-item-name">${escapeHtml(pl.name)}</div>
        <div class="playlist-item-meta">${pl.public ? "Public" : "Private"}${pl.collaborative ? " · Collaborative" : ""}</div>
      </div>
      <span class="mono small muted">${pl.totalItems.toLocaleString()} items</span>
    `;
    btn.addEventListener("click", () => startImport(pl.id, pl.name));
    els.playlistList.appendChild(btn);
  }
}

function renderTracks() {
  const tracks = state.cache?.tracks || [];
  const q = els.trackFilter.value.trim().toLowerCase();

  const filtered = q
    ? tracks.filter((t) => {
        const artistsText = t.artists.map((a) => a.name).join(", ").toLowerCase();
        return (
          t.title.toLowerCase().includes(q) ||
          artistsText.includes(q) ||
          t.album.toLowerCase().includes(q) ||
          (t.isrc && t.isrc.toLowerCase().includes(q))
        );
      })
    : tracks;

  const MAX_RENDER = 200;
  const slice = filtered.slice(0, MAX_RENDER);

  els.tracksTbody.innerHTML = slice
    .map((t, idx) => {
      const artists = t.artists.map((a) => a.name).join(", ");
      return `
        <tr>
          <td class="mono muted">${idx + 1}</td>
          <td>${escapeHtml(t.title)}</td>
          <td>${escapeHtml(artists)}</td>
          <td class="muted">${escapeHtml(t.album)}</td>
          <td class="mono muted">${escapeHtml(t.releaseDate || "—")}</td>
          <td class="mono muted">${escapeHtml(formatDate(t.addedAt))}</td>
          <td class="mono muted">${formatDuration(t.durationMs)}</td>
          <td class="mono muted">${escapeHtml(t.isrc || "—")}</td>
        </tr>
      `;
    })
    .join("");

  if (filtered.length > MAX_RENDER) {
    els.tracksShowing.textContent = `Showing first ${MAX_RENDER} of ${filtered.length.toLocaleString()} matching tracks. Use the filter above to narrow down.`;
  } else {
    els.tracksShowing.textContent = `Showing ${filtered.length.toLocaleString()} tracks.`;
  }
}

function renderUnprocessable() {
  const items = state.cache?.unprocessable || [];
  if (items.length === 0) {
    els.unprocessableEmpty.classList.remove("hidden");
    els.unprocessableTable.classList.add("hidden");
    els.unprocessableTbody.innerHTML = "";
    return;
  }

  els.unprocessableEmpty.classList.add("hidden");
  els.unprocessableTable.classList.remove("hidden");

  els.unprocessableTbody.innerHTML = items
    .map(
      (item) => `
      <tr>
        <td class="mono muted">${item.position}</td>
        <td>${escapeHtml(item.title)}</td>
        <td>${escapeHtml(item.artists)}</td>
        <td><span class="badge">${escapeHtml(item.reason)}</span></td>
        <td class="muted">${escapeHtml(item.detail)}</td>
      </tr>
    `
    )
    .join("");
}

function renderWorkspace() {
  const cache = state.cache;
  if (!cache) return;

  const tracks = cache.tracks || [];
  const unprocessable = cache.unprocessable || [];
  const withIsrc = tracks.filter((t) => Boolean(t.isrc)).length;

  els.cachedPlaylistName.textContent = cache.playlist?.name || "Playlist";
  const importedWhen = cache.importedAt
    ? new Date(cache.importedAt).toLocaleString()
    : "Unknown";
  els.cachedMeta.textContent = `Last imported ${importedWhen} · Cached locally`;

  els.statTracks.textContent = tracks.length.toLocaleString();
  els.statUnprocessable.textContent = unprocessable.length.toLocaleString();
  els.statIsrc.textContent = withIsrc.toLocaleString();

  els.tabTracksCount.textContent = tracks.length.toLocaleString();
  els.tabUnprocessableCount.textContent = unprocessable.length.toLocaleString();

  renderTracks();
  renderUnprocessable();
  initSplitControls();
  renderSplit();
  loadCreationLog();
  loadQuickSort();
  loadGenreStatus();
  showOnly([els.workspaceCard]);
}

function initSplitControls() {
  if (els.dimPrimary.options.length === 0) {
    for (const dim of DIMENSIONS) {
      const opt1 = document.createElement("option");
      opt1.value = dim.id;
      opt1.textContent = dim.label;
      els.dimPrimary.appendChild(opt1);
    }
    els.dimPrimary.value = "added_season";

    const noneOpt = document.createElement("option");
    noneOpt.value = "";
    noneOpt.textContent = "None";
    els.dimSecondary.appendChild(noneOpt);
    for (const dim of DIMENSIONS) {
      const opt2 = document.createElement("option");
      opt2.value = dim.id;
      opt2.textContent = dim.label;
      els.dimSecondary.appendChild(opt2);
    }
    els.dimSecondary.value = "";
  }

  if (state.customRules.length === 0 && state.cache?.tracks?.length) {
    state.customRules.push(createDefaultRule());
  }
  renderRulesBuilder();
}

function createDefaultRule() {
  const tracks = state.cache?.tracks || [];
  const defaultDim = "added_season";
  const values = listDimensionValues(tracks, defaultDim);
  return {
    id: `rule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: "Custom Group 1",
    conditions: [
      {
        dimension: defaultDim,
        key: values[0]?.key || "unknown"
      }
    ]
  };
}

function renderRulesBuilder() {
  const tracks = state.cache?.tracks || [];
  els.rulesList.innerHTML = "";

  state.customRules.forEach((rule, ruleIdx) => {
    const card = document.createElement("div");
    card.className = "rule-card";

    const header = document.createElement("div");
    header.className = "rule-header";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "input";
    nameInput.value = rule.name;
    nameInput.placeholder = "Proposed group name";
    nameInput.addEventListener("input", () => {
      rule.name = nameInput.value;
      renderSplit();
    });

    const addCondBtn = document.createElement("button");
    addCondBtn.type = "button";
    addCondBtn.className = "btn btn-ghost";
    addCondBtn.textContent = "+ AND";
    addCondBtn.addEventListener("click", () => {
      const dim = "release_decade";
      const vals = listDimensionValues(tracks, dim);
      rule.conditions.push({ dimension: dim, key: vals[0]?.key || "unknown" });
      renderRulesBuilder();
      renderSplit();
    });

    const removeRuleBtn = document.createElement("button");
    removeRuleBtn.type = "button";
    removeRuleBtn.className = "btn btn-ghost";
    removeRuleBtn.textContent = "Remove";
    removeRuleBtn.disabled = state.customRules.length <= 1;
    removeRuleBtn.addEventListener("click", () => {
      state.customRules.splice(ruleIdx, 1);
      renderRulesBuilder();
      renderSplit();
    });

    header.append(nameInput, addCondBtn, removeRuleBtn);
    card.appendChild(header);

    rule.conditions.forEach((cond, condIdx) => {
      const row = document.createElement("div");
      row.className = "condition-row";

      const badge = document.createElement("span");
      badge.className = "condition-and";
      badge.textContent = condIdx === 0 ? "WHERE" : "AND";

      const dimSelect = document.createElement("select");
      dimSelect.className = "select";
      for (const dim of DIMENSIONS) {
        const opt = document.createElement("option");
        opt.value = dim.id;
        opt.textContent = dim.label;
        dimSelect.appendChild(opt);
      }
      dimSelect.value = cond.dimension;

      const valSelect = document.createElement("select");
      valSelect.className = "select";
      const populateValues = () => {
        valSelect.innerHTML = "";
        const vals = listDimensionValues(tracks, cond.dimension);
        for (const v of vals) {
          const opt = document.createElement("option");
          opt.value = v.key;
          opt.textContent = `${v.label} (${v.count})`;
          valSelect.appendChild(opt);
        }
        if (vals.some((v) => v.key === cond.key)) {
          valSelect.value = cond.key;
        } else if (vals[0]) {
          cond.key = vals[0].key;
          valSelect.value = cond.key;
        }
      };
      populateValues();

      dimSelect.addEventListener("change", () => {
        cond.dimension = dimSelect.value;
        populateValues();
        renderSplit();
      });

      valSelect.addEventListener("change", () => {
        cond.key = valSelect.value;
        renderSplit();
      });

      const delCondBtn = document.createElement("button");
      delCondBtn.type = "button";
      delCondBtn.className = "btn btn-ghost";
      delCondBtn.textContent = "×";
      delCondBtn.title = "Remove condition";
      delCondBtn.disabled = rule.conditions.length <= 1;
      delCondBtn.addEventListener("click", () => {
        rule.conditions.splice(condIdx, 1);
        renderRulesBuilder();
        renderSplit();
      });

      row.append(badge, dimSelect, valSelect, delCondBtn);
      card.appendChild(row);
    });

    els.rulesList.appendChild(card);
  });
}

function renderSplit() {
  const tracks = state.cache?.tracks || [];
  let groups = [];
  let duplicates = { totalDuplicateEntries: 0, exactIdDuplicates: 0, isrcDuplicates: 0 };
  let unmatchedCount = 0;

  if (state.splitMode === "auto") {
    const dims = [els.dimPrimary.value];
    if (els.dimSecondary.value && els.dimSecondary.value !== els.dimPrimary.value) {
      dims.push(els.dimSecondary.value);
    }
    const order = els.groupOrder.value;
    const res = groupTracks(tracks, dims, { sortNewestFirst: order === "desc" });
    groups = res.groups;
    duplicates = res.duplicates;
    if (order === "count") {
      groups = [...groups].sort((a, b) => b.count - a.count);
    }
  } else {
    const res = splitByCustomRules(tracks, state.customRules);
    groups = res.groups;
    duplicates = res.duplicates;
    unmatchedCount = res.unmatchedCount;
    if (res.unmatchedCount > 0) {
      groups = [...groups, res.unmatched];
    }
  }

  if (duplicates.totalDuplicateEntries > 0) {
    els.duplicatesBanner.classList.remove("hidden");
    els.duplicatesBanner.textContent =
      `Duplicates flagged: ${duplicates.totalDuplicateEntries} track entries share a Spotify ID (${duplicates.exactIdDuplicates}) or ISRC (${duplicates.isrcDuplicates}).`;
  } else {
    els.duplicatesBanner.classList.add("hidden");
  }

  els.splitSummary.textContent =
    state.splitMode === "auto"
      ? `${groups.length.toLocaleString()} groups across ${tracks.length.toLocaleString()} tracks.`
      : `${state.customRules.length} rule(s) · ${unmatchedCount.toLocaleString()} unmatched tracks.`;

  state.lastSplitGroups = groups.filter((g) => g.count > 0);
  els.sendToPreviewBtn.disabled = state.lastSplitGroups.length === 0;

  els.groupsContainer.innerHTML = "";
  for (const group of groups) {
    const isExpanded = state.expandedGroups.has(group.id);
    const wrapper = document.createElement("div");
    wrapper.className = "group-item";

    const headerBtn = document.createElement("button");
    headerBtn.type = "button";
    headerBtn.className = "group-header";
    headerBtn.setAttribute("aria-expanded", String(isExpanded));
    headerBtn.innerHTML = `
      <span class="group-title">${escapeHtml(group.label)}</span>
      <span class="group-badges">
        ${group.duplicateCount > 0 ? `<span class="badge">${group.duplicateCount} dup</span>` : ""}
        <span class="count-pill mono">${group.count.toLocaleString()} songs</span>
      </span>
    `;
    headerBtn.addEventListener("click", () => {
      if (state.expandedGroups.has(group.id)) {
        state.expandedGroups.delete(group.id);
      } else {
        state.expandedGroups.add(group.id);
      }
      renderSplit();
    });
    wrapper.appendChild(headerBtn);

    if (isExpanded) {
      const body = document.createElement("div");
      body.className = "group-body";
      const rows = group.tracks
        .slice(0, 150)
        .map((t) => {
          const artists = t.artists.map((a) => a.name).join(", ");
          const dupBadge = t.isDuplicate
            ? `<span class="badge" title="${escapeHtml(t.duplicateReasons.join("; "))}">Duplicate</span>`
            : "";
          return `
            <tr>
              <td>${escapeHtml(t.title)} ${dupBadge}</td>
              <td>${escapeHtml(artists)}</td>
              <td class="mono muted">${escapeHtml(t.releaseDate || "—")}</td>
              <td class="mono muted">${escapeHtml(formatDate(t.addedAt))}</td>
            </tr>
          `;
        })
        .join("");

      body.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Artists</th>
                <th>Released</th>
                <th>Added</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        ${group.tracks.length > 150 ? `<p class="muted small table-footer">Showing first 150 of ${group.tracks.length.toLocaleString()} songs in this group.</p>` : ""}
      `;
      wrapper.appendChild(body);
    }

    els.groupsContainer.appendChild(wrapper);
  }
}

async function loadOwnedPlaylists() {
  els.playlistList.innerHTML = `<p class="muted small">Loading your playlists…</p>`;
  showOnly([els.pickerCard]);
  els.cancelPickerBtn.classList.toggle("hidden", !state.cache);

  const res = await fetch("/api/playlists");
  const data = await res.json();
  if (!res.ok) {
    els.playlistList.innerHTML = `<p class="muted small">${escapeHtml(data.error || "Failed to load playlists")}</p>`;
    return;
  }

  state.playlists = data.playlists || [];
  renderPlaylists();
  els.playlistFilter.focus();
}

async function loadCachedPlaylist() {
  const res = await fetch("/api/cache");
  if (!res.ok) return null;
  return res.json();
}

async function startImport(playlistId, playlistName) {
  showOnly([els.progressCard]);
  els.progressTitle.textContent = `Importing "${playlistName}"…`;
  els.progressCount.textContent = "0 / ?";
  els.progressFill.style.width = "0%";
  els.progressDetail.textContent = "Requesting first page from Spotify…";

  const response = await fetch("/api/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playlistId, playlistName })
  });

  if (!response.ok || !response.body) {
    els.progressDetail.textContent = "Import request failed.";
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary;
    while ((boundary = buffer.indexOf("\n\n")) !== -1) {
      const rawEvent = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);

      let eventType = "message";
      let dataStr = "";
      for (const line of rawEvent.split("\n")) {
        if (line.startsWith("event:")) {
          eventType = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataStr += line.slice(5).trim();
        }
      }

      if (!dataStr) continue;
      const payload = JSON.parse(dataStr);

      if (eventType === "progress") {
        const total = payload.total || payload.fetched || 1;
        const pct = Math.min(100, Math.round((payload.fetched / total) * 100));
        els.progressCount.textContent = `${payload.fetched.toLocaleString()} / ${total.toLocaleString()}`;
        els.progressFill.style.width = `${pct}%`;
        els.progressDetail.textContent = `Loaded page ${payload.page}…`;
      } else if (eventType === "rate_limit") {
        els.progressDetail.textContent = `Rate limited by Spotify. Waiting ${payload.retryAfterSeconds}s (Retry-After)…`;
      } else if (eventType === "done") {
        state.cache = await loadCachedPlaylist();
        renderWorkspace();
        return;
      } else if (eventType === "error") {
        els.progressDetail.textContent = `Error: ${payload.message}`;
        return;
      }
    }
  }
}

function setActiveTab(tab) {
  state.activeTab = tab;
  const isTracks = tab === "tracks";
  const isSplit = tab === "split";
  const isQuicksort = tab === "quicksort";
  const isGenres = tab === "genres";
  const isPreview = tab === "preview";
  const isUnproc = tab === "unprocessable";

  els.tabTracks.classList.toggle("active", isTracks);
  els.tabSplit.classList.toggle("active", isSplit);
  els.tabQuicksort.classList.toggle("active", isQuicksort);
  els.tabGenres.classList.toggle("active", isGenres);
  els.tabPreview.classList.toggle("active", isPreview);
  els.tabUnprocessable.classList.toggle("active", isUnproc);

  els.tabTracks.setAttribute("aria-selected", String(isTracks));
  els.tabSplit.setAttribute("aria-selected", String(isSplit));
  els.tabQuicksort.setAttribute("aria-selected", String(isQuicksort));
  els.tabGenres.setAttribute("aria-selected", String(isGenres));
  els.tabPreview.setAttribute("aria-selected", String(isPreview));
  els.tabUnprocessable.setAttribute("aria-selected", String(isUnproc));

  els.panelTracks.classList.toggle("hidden", !isTracks);
  els.panelSplit.classList.toggle("hidden", !isSplit);
  els.panelQuicksort.classList.toggle("hidden", !isQuicksort);
  els.panelGenres.classList.toggle("hidden", !isGenres);
  els.panelPreview.classList.toggle("hidden", !isPreview);
  els.panelUnprocessable.classList.toggle("hidden", !isUnproc);
}

async function loadGenreStatus() {
  const res = await fetch("/api/genres/status");
  if (!res.ok) return;
  state.genreStatus = await res.json();
  renderGenres();

  if (state.genreStatus.running && !state.genrePollTimer) {
    state.genrePollTimer = setInterval(loadGenreStatus, 2000);
  } else if (!state.genreStatus.running && state.genrePollTimer) {
    clearInterval(state.genrePollTimer);
    state.genrePollTimer = null;
  }
}

function renderGenres() {
  const gs = state.genreStatus;
  const tracks = state.cache?.tracks || [];
  if (!gs) return;

  els.genresMapPath.textContent = gs.genreMapPath || "genre-map.json";
  const pct =
    gs.totalUniqueIsrcs > 0
      ? Math.round((gs.cachedCount / gs.totalUniqueIsrcs) * 100)
      : 0;
  els.genresProgressText.textContent =
    `${gs.cachedCount.toLocaleString()} / ${gs.totalUniqueIsrcs.toLocaleString()} unique ISRCs cached`;
  els.genresProgressFill.style.width = `${pct}%`;

  els.genresStartBtn.classList.toggle("hidden", gs.running || gs.remainingCount === 0);
  els.genresStopBtn.classList.toggle("hidden", !gs.running);

  if (gs.running) {
    els.genresStatusText.textContent = "Looking up tags in background (≤ 1 req/sec)…";
  } else if (gs.lastError) {
    els.genresStatusText.textContent = `Last error: ${gs.lastError}`;
  } else if (gs.remainingCount === 0 && gs.totalUniqueIsrcs > 0) {
    els.genresStatusText.textContent = "All ISRCs cached";
  } else {
    els.genresStatusText.textContent = `${gs.remainingCount.toLocaleString()} remaining`;
  }

  const level = els.genresLevelSelect.value;
  const { groups } = groupTracksByGenre(tracks, gs.tagCache || {}, gs.genreMap || {}, { level });
  state.lastGenreGroups = groups.filter((g) => g.count > 0);
  els.genresSendPreviewBtn.disabled = state.lastGenreGroups.length === 0;

  els.genresGroupsContainer.innerHTML = "";
  for (const group of groups) {
    const isExpanded = state.expandedGenreGroups.has(group.id);
    const wrapper = document.createElement("div");
    wrapper.className = "group-item";

    const headerBtn = document.createElement("button");
    headerBtn.type = "button";
    headerBtn.className = "group-header";
    headerBtn.setAttribute("aria-expanded", String(isExpanded));
    headerBtn.innerHTML = `
      <span class="group-title">${escapeHtml(group.label)}</span>
      <span class="group-badges">
        ${group.duplicateCount > 0 ? `<span class="badge">${group.duplicateCount} dup</span>` : ""}
        <span class="count-pill mono">${group.count.toLocaleString()} songs</span>
      </span>
    `;
    headerBtn.addEventListener("click", () => {
      if (state.expandedGenreGroups.has(group.id)) {
        state.expandedGenreGroups.delete(group.id);
      } else {
        state.expandedGenreGroups.add(group.id);
      }
      renderGenres();
    });
    wrapper.appendChild(headerBtn);

    if (isExpanded) {
      const body = document.createElement("div");
      body.className = "group-body";
      const rows = group.tracks
        .slice(0, 150)
        .map((t) => {
          const artists = t.artists.map((a) => a.name).join(", ");
          const tagsText = t.genreTags?.length ? t.genreTags.join(", ") : "No tags";
          return `
            <tr>
              <td>${escapeHtml(t.title)}</td>
              <td>${escapeHtml(artists)}</td>
              <td class="muted small">${escapeHtml(tagsText)}</td>
            </tr>
          `;
        })
        .join("");
      body.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Artists</th>
                <th>MusicBrainz Tags</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        ${group.tracks.length > 150 ? `<p class="muted small table-footer">Showing first 150 of ${group.tracks.length.toLocaleString()} songs.</p>` : ""}
      `;
      wrapper.appendChild(body);
    }

    els.genresGroupsContainer.appendChild(wrapper);
  }
}

async function loadQuickSort() {
  const sourceId = state.cache?.playlist?.id || "";
  const res = await fetch("/api/quick-sort");
  const data = res.ok ? await res.json() : { quickSort: null };
  if (data.quickSort && data.quickSort.sourcePlaylistId === sourceId) {
    state.quickSort = data.quickSort;
  } else {
    state.quickSort = createQuickSortState(sourceId);
  }
  renderQuickSort();
}

async function persistQuickSort() {
  if (!state.quickSort) return;
  els.qsSaveStatus.textContent = "Saving…";
  const res = await fetch("/api/quick-sort", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(state.quickSort)
  });
  els.qsSaveStatus.textContent = res.ok ? "Saved" : "Save failed";
}

function renderQuickSort() {
  const tracks = state.cache?.tracks || [];
  const qs = state.quickSort;
  if (!qs) return;

  els.qsAddBucketBtn.disabled = qs.buckets.length >= MAX_QUICK_SORT_BUCKETS;
  els.qsRequeueBtn.classList.toggle("hidden", qs.skippedIndices.length === 0);

  // Render editable bucket chips
  els.qsBucketsBar.innerHTML = "";
  qs.buckets.forEach((bucket, idx) => {
    const chip = document.createElement("div");
    chip.className = "qs-bucket-chip";

    const keyBadge = document.createElement("kbd");
    keyBadge.textContent = String(idx + 1);

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "input qs-bucket-name";
    nameInput.value = bucket.name;
    nameInput.setAttribute("aria-label", `Playlist ${idx + 1} name`);
    nameInput.addEventListener("change", async () => {
      bucket.name = nameInput.value.trim() || `Playlist ${idx + 1}`;
      renderQuickSort();
      await persistQuickSort();
    });

    const countSpan = document.createElement("span");
    countSpan.className = "mono small muted";
    countSpan.textContent = String(bucket.trackIndices.length);

    chip.append(keyBadge, nameInput, countSpan);

    if (bucket.trackIndices.length === 0 && qs.buckets.length > 1) {
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "btn btn-ghost";
      removeBtn.style.padding = "2px 7px";
      removeBtn.textContent = "×";
      removeBtn.title = "Remove empty playlist";
      removeBtn.addEventListener("click", async () => {
        qs.buckets.splice(idx, 1);
        renderQuickSort();
        await persistQuickSort();
      });
      chip.appendChild(removeBtn);
    }

    els.qsBucketsBar.appendChild(chip);
  });

  const unsorted = getUnsortedIndices(tracks.length, qs);
  const sortedCount = qs.buckets.reduce((s, b) => s + b.trackIndices.length, 0);
  const skippedCount = qs.skippedIndices.length;
  const handledCount = sortedCount + skippedCount;
  const pct = tracks.length > 0 ? Math.round((handledCount / tracks.length) * 100) : 0;

  els.qsProgressStats.textContent =
    `Sorted: ${sortedCount.toLocaleString()} · Skipped: ${skippedCount.toLocaleString()} · Remaining: ${unsorted.length.toLocaleString()}`;
  els.qsProgressFill.style.width = `${pct}%`;
  els.qsUndoBtn.disabled = qs.history.length === 0;
  els.qsSendPreviewBtn.disabled = sortedCount === 0;

  const currentIdx = getCurrentTrackIndex(tracks.length, qs);
  if (currentIdx === null) {
    els.qsSongCard.classList.add("hidden");
    els.qsDoneCard.classList.remove("hidden");
    els.qsDoneSummary.textContent =
      `Sorted ${sortedCount.toLocaleString()} song(s) into ${qs.buckets.filter((b) => b.trackIndices.length > 0).length} playlist(s). Skipped ${skippedCount.toLocaleString()}.`;
    return;
  }

  els.qsSongCard.classList.remove("hidden");
  els.qsDoneCard.classList.add("hidden");

  const track = tracks[currentIdx];
  els.qsSongTitle.textContent = track.title;
  els.qsSongArtists.textContent = track.artists.map((a) => a.name).join(", ");
  els.qsSongMeta.innerHTML = `
    <span>Album: <strong>${escapeHtml(track.album || "—")}</strong></span>
    <span>Released: <span class="mono">${escapeHtml(track.releaseDate || "—")}</span></span>
    <span>Added: <span class="mono">${escapeHtml(formatDate(track.addedAt))}</span></span>
    <span>Duration: <span class="mono">${formatDuration(track.durationMs)}</span></span>
  `;

  els.qsAssignButtons.innerHTML = "";
  qs.buckets.forEach((bucket, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-ghost";
    btn.innerHTML = `<kbd>${idx + 1}</kbd> ${escapeHtml(bucket.name)}`;
    btn.addEventListener("click", () => handleQuickSortAssign(idx));
    els.qsAssignButtons.appendChild(btn);
  });
}

async function handleQuickSortAssign(bucketIdx) {
  const tracks = state.cache?.tracks || [];
  if (!state.quickSort) return;
  state.quickSort = assignCurrentTrack(tracks.length, state.quickSort, bucketIdx);
  renderQuickSort();
  await persistQuickSort();
}

async function handleQuickSortSkip() {
  const tracks = state.cache?.tracks || [];
  if (!state.quickSort) return;
  state.quickSort = skipCurrentTrack(tracks.length, state.quickSort);
  renderQuickSort();
  await persistQuickSort();
}

async function handleQuickSortUndo() {
  if (!state.quickSort || state.quickSort.history.length === 0) return;
  state.quickSort = undoLastAction(state.quickSort);
  renderQuickSort();
  await persistQuickSort();
}

async function loadCreationLog() {
  const res = await fetch("/api/creation-log");
  if (!res.ok) return;
  state.creationLog = await res.json();
  renderCreationLog();
}

function renderCreationLog() {
  const entries = Object.values(state.creationLog?.entries || {});
  if (entries.length === 0) {
    els.creationLogSection.classList.add("hidden");
    return;
  }

  els.creationLogSection.classList.remove("hidden");
  entries.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));

  els.creationLogList.innerHTML = entries
    .map((e) => {
      const statusPill =
        e.status === "completed"
          ? `<span class="count-pill">completed</span>`
          : `<span class="badge">in_progress (${e.addedCount}/${e.totalTracks})</span>`;
      const link = e.spotifyPlaylistUrl
        ? `<a class="log-link" href="${escapeHtml(e.spotifyPlaylistUrl)}" target="_blank" rel="noopener">Open in Spotify</a>`
        : "";
      return `
        <div class="log-entry">
          <div>
            <strong>${escapeHtml(e.name)}</strong>
            <span class="muted small">· ${e.addedCount}/${e.totalTracks} songs</span>
          </div>
          <div class="actions">
            ${statusPill}
            ${link}
          </div>
        </div>
      `;
    })
    .join("");
}

function renderPreview() {
  const includedCount = state.proposal.filter((g) => g.included !== false).length;
  els.tabPreviewCount.textContent = `${includedCount}/${state.proposal.length}`;

  // Prune stale merge selections
  const validIds = new Set(state.proposal.map((g) => g.id));
  for (const id of Array.from(state.selectedMergeIds)) {
    if (!validIds.has(id)) state.selectedMergeIds.delete(id);
  }

  const hasProposal = state.proposal.length > 0;
  els.previewSelectAllBtn.classList.toggle("hidden", !hasProposal);
  els.previewSelectNoneBtn.classList.toggle("hidden", !hasProposal);

  const mergeCount = state.selectedMergeIds.size;
  els.mergeSelectedBtn.classList.toggle("hidden", mergeCount < 2);
  els.mergeNameInput.classList.toggle("hidden", mergeCount < 2);
  els.mergeSelectedBtn.textContent = `Merge selected (${mergeCount})`;

  if (!hasProposal) {
    els.previewEmpty.classList.remove("hidden");
    els.previewList.innerHTML = "";
    els.previewConfirmBox.classList.add("hidden");
    return;
  }

  els.previewEmpty.classList.add("hidden");
  els.previewConfirmBox.classList.remove("hidden");
  els.previewList.innerHTML = "";

  for (const group of state.proposal) {
    const isIncluded = group.included !== false;

    const card = document.createElement("div");
    card.className = isIncluded ? "preview-item" : "preview-item preview-item-excluded";

    const row = document.createElement("div");
    row.className = "preview-row";

    const includeBtn = document.createElement("button");
    includeBtn.type = "button";
    includeBtn.className = isIncluded ? "btn btn-include active" : "btn btn-ghost";
    includeBtn.textContent = isIncluded ? "✓ Create" : "Skipped";
    includeBtn.title = "Toggle whether this playlist will be created";
    includeBtn.addEventListener("click", () => {
      group.included = !isIncluded;
      renderPreview();
    });

    const mergeLabel = document.createElement("label");
    mergeLabel.className = "merge-check-label";
    mergeLabel.title = "Select to merge with another group";
    const mergeCheck = document.createElement("input");
    mergeCheck.type = "checkbox";
    mergeCheck.checked = state.selectedMergeIds.has(group.id);
    mergeCheck.addEventListener("change", () => {
      if (mergeCheck.checked) {
        state.selectedMergeIds.add(group.id);
      } else {
        state.selectedMergeIds.delete(group.id);
      }
      renderPreview();
    });
    mergeLabel.append(mergeCheck, document.createTextNode("Merge"));

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "input preview-name-input";
    nameInput.value = group.name;
    nameInput.setAttribute("aria-label", "Proposed playlist name");
    nameInput.addEventListener("change", () => {
      state.proposal = renameProposalGroup(state.proposal, group.id, nameInput.value);
      renderPreviewPlan();
    });

    const countSpan = document.createElement("span");
    countSpan.className = "count-pill mono";
    countSpan.textContent = `${group.tracks.length.toLocaleString()} songs`;

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "btn btn-ghost";
    const isExpanded = state.expandedPreviewIds.has(group.id);
    toggleBtn.textContent = isExpanded ? "Hide songs" : "Edit songs";
    toggleBtn.addEventListener("click", () => {
      if (state.expandedPreviewIds.has(group.id)) {
        state.expandedPreviewIds.delete(group.id);
      } else {
        state.expandedPreviewIds.add(group.id);
      }
      renderPreview();
    });

    const discardBtn = document.createElement("button");
    discardBtn.type = "button";
    discardBtn.className = "btn btn-danger-ghost";
    discardBtn.textContent = "Discard";
    discardBtn.addEventListener("click", () => {
      state.proposal = discardProposalGroup(state.proposal, group.id);
      renderPreview();
    });

    row.append(includeBtn, mergeLabel, nameInput, countSpan, toggleBtn, discardBtn);
    card.appendChild(row);

    if (isExpanded) {
      const body = document.createElement("div");
      body.className = "group-body";
      const table = document.createElement("table");
      table.className = "data-table";
      table.innerHTML = `
        <thead>
          <tr>
            <th>Title</th>
            <th>Artists</th>
            <th></th>
          </tr>
        </thead>
        <tbody></tbody>
      `;
      const tbody = table.querySelector("tbody");
      group.tracks.forEach((t, idx) => {
        const tr = document.createElement("tr");
        const artists = t.artists.map((a) => a.name).join(", ");
        tr.innerHTML = `
          <td>${escapeHtml(t.title)}</td>
          <td class="muted">${escapeHtml(artists)}</td>
          <td style="text-align:right"></td>
        `;
        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "btn btn-ghost";
        removeBtn.textContent = "Remove";
        removeBtn.addEventListener("click", () => {
          state.proposal = removeTrackFromProposalGroup(state.proposal, group.id, idx);
          renderPreview();
        });
        tr.lastElementChild.appendChild(removeBtn);
        tbody.appendChild(tr);
      });
      body.appendChild(table);
      card.appendChild(body);
    }

    els.previewList.appendChild(card);
  }

  renderPreviewPlan();
}

function renderPreviewPlan() {
  const included = state.proposal.filter((g) => g.included !== false);
  const totalSongs = included.reduce((sum, g) => sum + g.tracks.length, 0);
  const totalBatches = included.reduce(
    (sum, g) => sum + Math.ceil(g.tracks.length / MAX_SPOTIFY_ADD_BATCH),
    0
  );

  if (included.length === 0) {
    els.previewPlanSummary.textContent =
      "No playlists selected for creation. Click \"Skipped\" on a group above to include it.";
    els.previewPlanList.innerHTML = "";
    els.confirmCreateCheckbox.checked = false;
    els.confirmCreateCheckbox.disabled = true;
    els.createPlaylistsBtn.disabled = true;
    return;
  }

  els.confirmCreateCheckbox.disabled = false;
  els.previewPlanSummary.textContent =
    `${included.length} private playlist(s) · ${totalSongs.toLocaleString()} song(s) · ${totalBatches} API batch call(s) (max ${MAX_SPOTIFY_ADD_BATCH}/batch). Source playlist will not be touched.`;

  els.previewPlanList.innerHTML = included
    .map(
      (g) =>
        `<li><strong>${escapeHtml(g.name)}</strong> — ${g.tracks.length.toLocaleString()} songs (private)</li>`
    )
    .join("");

  els.confirmCreateCheckbox.checked = false;
  els.createPlaylistsBtn.disabled = true;
}

async function startCreatePlaylists() {
  const included = state.proposal.filter((g) => g.included !== false);
  if (!els.confirmCreateCheckbox.checked || included.length === 0) return;

  els.createPlaylistsBtn.disabled = true;
  els.createProgressBox.classList.remove("hidden");
  els.createProgressText.textContent = "Starting playlist creation…";

  const payload = {
    confirmed: true,
    sourcePlaylistId: state.cache?.playlist?.id || "",
    groups: included.map((g) => ({
      name: g.name,
      uris: g.tracks.map((t) => t.uri)
    }))
  };

  const response = await fetch("/api/create-playlists", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => "");
    let detail = text;
    try {
      const parsed = JSON.parse(text);
      if (parsed?.error) detail = parsed.error;
    } catch {
      // keep raw text
    }
    const hint =
      response.status === 404
        ? " (If you updated Watershed while the server was running, close the Watershed terminal and re-open Start Watershed.bat.)"
        : "";
    els.createProgressText.textContent = `Failed to start creation run (HTTP ${response.status}): ${detail || "Unknown error"}${hint}`;
    els.createPlaylistsBtn.disabled = false;
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary;
    while ((boundary = buffer.indexOf("\n\n")) !== -1) {
      const rawEvent = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);

      let eventType = "message";
      let dataStr = "";
      for (const line of rawEvent.split("\n")) {
        if (line.startsWith("event:")) eventType = line.slice(6).trim();
        else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      const evt = JSON.parse(dataStr);

      if (eventType === "progress") {
        if (evt.type === "creating_playlist") {
          els.createProgressText.textContent = `(${evt.index}/${evt.totalGroups}) Creating "${evt.name}"…`;
        } else if (evt.type === "resuming_playlist") {
          els.createProgressText.textContent = `(${evt.index}/${evt.totalGroups}) Resuming "${evt.name}" from ${evt.alreadyAdded}/${evt.totalTracks}…`;
        } else if (evt.type === "batch_added") {
          els.createProgressText.textContent = `(${evt.index}/${evt.totalGroups}) "${evt.name}": added ${evt.addedCount}/${evt.totalTracks} songs…`;
        } else if (evt.type === "group_skipped") {
          els.createProgressText.textContent = `(${evt.index}/${evt.totalGroups}) Skipped "${evt.name}" (already created).`;
        }
      } else if (eventType === "rate_limit") {
        els.createProgressText.textContent = `Rate limited by Spotify. Waiting ${evt.retryAfterSeconds}s (Retry-After)…`;
      } else if (eventType === "done") {
        els.createProgressText.textContent = `Done! Created: ${evt.created}, Resumed: ${evt.resumed}, Skipped (already created): ${evt.skipped}.`;
        await loadCreationLog();
        return;
      } else if (eventType === "error") {
        els.createProgressText.textContent = `Stopped with error: ${evt.message}. You can re-run to resume from the last completed batch.`;
        els.createPlaylistsBtn.disabled = false;
        await loadCreationLog();
        return;
      }
    }
  }
}

async function init() {
  const params = new URLSearchParams(window.location.search);
  const authError = params.get("authError");
  if (authError) {
    els.authErrorBanner.textContent = `Spotify sign-in did not complete: ${authError}`;
    els.authErrorBanner.classList.remove("hidden");
    window.history.replaceState({}, "", "/");
  }

  const res = await fetch("/api/status");
  state.status = await res.json();

  if (!state.status.configured) {
    els.redirectUriBox.textContent = state.status.redirectUri;
    showOnly([els.setupCard]);
    return;
  }

  if (!state.status.authenticated) {
    els.userControls.classList.add("hidden");
    showOnly([els.loginCard]);
    return;
  }

  els.userControls.classList.remove("hidden");
  els.userName.textContent = state.status.user?.displayName || "Signed in";

  if (state.status.hasCache) {
    state.cache = await loadCachedPlaylist();
    if (state.cache) {
      renderWorkspace();
      return;
    }
  }

  await loadOwnedPlaylists();
}

els.logoutBtn.addEventListener("click", async () => {
  await fetch("/auth/logout", { method: "POST" });
  window.location.reload();
});

els.reloadPlaylistsBtn.addEventListener("click", loadOwnedPlaylists);
els.cancelPickerBtn.addEventListener("click", renderWorkspace);
els.switchPlaylistBtn.addEventListener("click", loadOwnedPlaylists);
els.refreshBtn.addEventListener("click", () => {
  if (!state.cache?.playlist?.id) return;
  startImport(state.cache.playlist.id, state.cache.playlist.name);
});

els.playlistFilter.addEventListener("input", renderPlaylists);
els.trackFilter.addEventListener("input", renderTracks);
els.tabTracks.addEventListener("click", () => setActiveTab("tracks"));
els.tabSplit.addEventListener("click", () => setActiveTab("split"));
els.tabQuicksort.addEventListener("click", () => {
  renderQuickSort();
  setActiveTab("quicksort");
});
els.tabGenres.addEventListener("click", () => {
  loadGenreStatus();
  setActiveTab("genres");
});
els.genresStartBtn.addEventListener("click", async () => {
  await fetch("/api/genres/start", { method: "POST" });
  await loadGenreStatus();
});
els.genresStopBtn.addEventListener("click", async () => {
  await fetch("/api/genres/stop", { method: "POST" });
  await loadGenreStatus();
});
els.genresReloadBtn.addEventListener("click", loadGenreStatus);
els.genresLevelSelect.addEventListener("change", renderGenres);
els.genresSendPreviewBtn.addEventListener("click", () => {
  state.proposal = createProposalFromGroups(state.lastGenreGroups);
  state.selectedMergeIds.clear();
  state.expandedPreviewIds.clear();
  renderPreview();
  setActiveTab("preview");
});
els.tabPreview.addEventListener("click", () => {
  renderPreview();
  setActiveTab("preview");
});
els.tabUnprocessable.addEventListener("click", () => setActiveTab("unprocessable"));

els.qsSkipBtn.addEventListener("click", handleQuickSortSkip);
els.qsUndoBtn.addEventListener("click", handleQuickSortUndo);
els.qsAddBucketBtn.addEventListener("click", async () => {
  if (!state.quickSort || state.quickSort.buckets.length >= MAX_QUICK_SORT_BUCKETS) return;
  const num = state.quickSort.buckets.length + 1;
  state.quickSort.buckets.push({
    id: `b_${Date.now()}`,
    name: `Playlist ${num}`,
    trackIndices: []
  });
  renderQuickSort();
  await persistQuickSort();
});
els.qsRequeueBtn.addEventListener("click", async () => {
  if (!state.quickSort) return;
  state.quickSort = requeueSkipped(state.quickSort);
  renderQuickSort();
  await persistQuickSort();
});
els.qsSendPreviewBtn.addEventListener("click", () => {
  const tracks = state.cache?.tracks || [];
  state.proposal = buildProposalFromQuickSort(tracks, state.quickSort);
  state.selectedMergeIds.clear();
  state.expandedPreviewIds.clear();
  renderPreview();
  setActiveTab("preview");
});

document.addEventListener("keydown", (e) => {
  if (state.activeTab !== "quicksort") return;
  const tag = e.target?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;

  if (e.key >= "1" && e.key <= "9") {
    const idx = Number.parseInt(e.key, 10) - 1;
    if (state.quickSort && idx < state.quickSort.buckets.length) {
      e.preventDefault();
      handleQuickSortAssign(idx);
    }
  } else if (e.key === "s" || e.key === "S") {
    e.preventDefault();
    handleQuickSortSkip();
  } else if (e.key === "z" || e.key === "Z") {
    e.preventDefault();
    handleQuickSortUndo();
  }
});

els.sendToPreviewBtn.addEventListener("click", () => {
  state.proposal = createProposalFromGroups(state.lastSplitGroups);
  state.selectedMergeIds.clear();
  state.expandedPreviewIds.clear();
  renderPreview();
  setActiveTab("preview");
});

els.mergeSelectedBtn.addEventListener("click", () => {
  const ids = Array.from(state.selectedMergeIds);
  state.proposal = mergeProposalGroups(
    state.proposal,
    ids,
    els.mergeNameInput.value
  );
  state.selectedMergeIds.clear();
  els.mergeNameInput.value = "";
  renderPreview();
});

els.previewSelectAllBtn.addEventListener("click", () => {
  for (const g of state.proposal) g.included = true;
  renderPreview();
});

els.previewSelectNoneBtn.addEventListener("click", () => {
  for (const g of state.proposal) g.included = false;
  renderPreview();
});

els.confirmCreateCheckbox.addEventListener("change", () => {
  const hasIncluded = state.proposal.some((g) => g.included !== false);
  els.createPlaylistsBtn.disabled = !els.confirmCreateCheckbox.checked || !hasIncluded;
});

els.createPlaylistsBtn.addEventListener("click", startCreatePlaylists);

els.modeAutoBtn.addEventListener("click", () => {
  state.splitMode = "auto";
  els.modeAutoBtn.classList.add("active");
  els.modeRulesBtn.classList.remove("active");
  els.autoControls.classList.remove("hidden");
  els.rulesControls.classList.add("hidden");
  renderSplit();
});

els.modeRulesBtn.addEventListener("click", () => {
  state.splitMode = "rules";
  els.modeRulesBtn.classList.add("active");
  els.modeAutoBtn.classList.remove("active");
  els.rulesControls.classList.remove("hidden");
  els.autoControls.classList.add("hidden");
  renderRulesBuilder();
  renderSplit();
});

els.dimPrimary.addEventListener("change", renderSplit);
els.dimSecondary.addEventListener("change", renderSplit);
els.groupOrder.addEventListener("change", renderSplit);
els.addRuleBtn.addEventListener("click", () => {
  const next = createDefaultRule();
  next.name = `Custom Group ${state.customRules.length + 1}`;
  state.customRules.push(next);
  renderRulesBuilder();
  renderSplit();
});

init();
