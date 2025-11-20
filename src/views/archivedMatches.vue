<!-- /src/views/archivedMatches.vue -->
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  fetchArchivedMatches,
  fetchArchivedCoefficients,
  type ArchivedMatch,
  type ArchivedCoefficient,
  type ArchivedLeague,
} from '@/services/index';
import { isAdmin } from '@/services/account'
import { useAccount } from '@/services/account'


// функция форматирования created_at
function formatDateTime(value?: string) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;

  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}


const { logOut } = useAccount()
const isAdminStorageValue = ref(sessionStorage.getItem('isAdmin'))

const loadingList = ref(false);
const listError = ref<string | null>(null);

// все лиги с матчами
const leagues = ref<ArchivedLeague[]>([]);

// выбранная лига
const selectedLeagueName = ref<string | ''>('');

// тип "объединённого матча" для одной карточки
type CombinedMatch = {
  name: string;
  fb?: ArchivedMatch;
  ob?: ArchivedMatch;
};

const MAX_DIFF_MS = 1.5 * 60 * 60 * 1000;

function normalizeWords(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function commonWordsCount(a: string, b: string): number {
  const wa = normalizeWords(a);
  const wb = normalizeWords(b);
  const setB = new Set(wb);
  let count = 0;
  for (const w of wa) {
    if (setB.has(w)) count++;
  }
  return count;
}

function timeDiffOk(a?: string, b?: string): boolean {
  if (!a || !b) return true; // если нет даты — не режем по времени
  const da = new Date(a).getTime();
  const db = new Date(b).getTime();
  if (!Number.isFinite(da) || !Number.isFinite(db)) return true;
  return Math.abs(da - db) <= MAX_DIFF_MS;
}

// матчи текущей выбранной лиги, объединённые по "похожести" имени и времени
const combinedMatches = computed<CombinedMatch[]>(() => {
  if (!selectedLeagueName.value) return [];
  const league = leagues.value.find(l => l.league_name === selectedLeagueName.value);
  if (!league) return [];

  const fbMatches = league.matches.filter(m => m.bookmaker === 'fb');
  const obMatches = league.matches.filter(m => m.bookmaker === 'ob');

  const usedObIds = new Set<number>();
  const result: CombinedMatch[] = [];

  // для каждого FB ищем лучший OB
  for (const fb of fbMatches) {
    let bestOb: ArchivedMatch | undefined;
    let bestCommon = 0;

    for (const ob of obMatches) {
      if (usedObIds.has(ob.id)) continue;

      // проверка по времени
      if (!timeDiffOk(fb.created_at, ob.created_at)) continue;

      const common = commonWordsCount(fb.name, ob.name);
      if (common >= 2 && common > bestCommon) {
        bestCommon = common;
        bestOb = ob;
      }
    }

    if (bestOb) {
      usedObIds.add(bestOb.id);
      result.push({
        name: fb.name, // можно ob.name или как-то склеивать, если надо
        fb,
        ob: bestOb,
      });
    } else {
      // FB без пары
      result.push({ name: fb.name, fb });
    }
  }

  // OB, которые не попали ни в одну пару (висят отдельно)
  for (const ob of obMatches) {
    if (!usedObIds.has(ob.id)) {
      result.push({ name: ob.name, ob });
    }
  }

  return result;
});

// какая карточка раскрыта сейчас (по имени матча + названию лиги)
const openKey = ref<string | null>(null);

// кэш загруженных коэффициентов по id матча (по-прежнему по id)
const coeffByMatch = ref<Record<number, ArchivedCoefficient[]>>({});
const rowLoading = ref<Record<number, boolean>>({});
const rowError = ref<Record<number, string | null>>({});

onMounted(async () => {
  loadingList.value = true;
  listError.value = null;
  try {
    const data = await fetchArchivedMatches(); // грузим все лиги
    leagues.value = data;
    if (leagues.value.length) {
      selectedLeagueName.value = leagues.value[0].league_name;
    }
  } catch (e: any) {
    listError.value = e?.response?.data?.detail || 'Ошибка загрузки архивных матчей';
  } finally {
    loadingList.value = false;
  }
});

// key для открытия/закрытия карточки — чтобы был уникален в рамках лиги
const getCardKey = (cm: CombinedMatch) =>
  `${selectedLeagueName.value}__${cm.name}`;

async function toggleMatch(cm: CombinedMatch) {
  const key = getCardKey(cm);

  if (openKey.value === key) {
    openKey.value = null; // закрыть
    return;
  }
  openKey.value = key;   // открыть

  // список матчей (fb/ob), которые есть в этой карточке
  const matchesToLoad = [cm.fb, cm.ob].filter(Boolean) as ArchivedMatch[];

  for (const m of matchesToLoad) {
    const id = m.id;
    if (!coeffByMatch.value[id]) {
      rowLoading.value[id] = true;
      rowError.value[id] = null;
      try {
        const rows = await fetchArchivedCoefficients(id);
        coeffByMatch.value[id] = rows;
      } catch (e: any) {
        rowError.value[id] = e?.response?.data?.detail || 'Ошибка загрузки коэффициентов';
      } finally {
        rowLoading.value[id] = false;
      }
    }
  }
}

// фон для заголовка полосы матча (не точка, а вся полоса)
function bookmakerColor(bm: string | undefined) {
  if (bm === 'fb') return '#d0deea'; // голубоватая
  if (bm === 'ob') return '#ffffff'; // белая
  return '#d0deea'; // по умолчанию
}

// функция для смена цвета коэффицента
function getDeltaClass(curr?: string | null, prev?: string | null) {
  const c = Number(curr);
  const p = Number(prev);
  if (Number.isFinite(c) && Number.isFinite(p)) {
    if (c < p) return 'down';
    if (c > p) return 'up';
  }
  return '';
}

</script>


<template>
  <div class="archive-page">
    <!-- верхняя панель как была -->
    <div class="up-panel--wrp">
      <div class="up-panel">
        <p>FB - <span class="blue">Синий</span></p>
        <p>OB - <span class="white">Белый</span></p>
      </div>
      <div class="up-panel__btns-wrp">
        <button class="btn" @click="$router.push({ name: 'main' })">
          Матчи
        </button>
      </div>
      <div class="up-panel__lk-btns--wrp">
        <button
          class="btn btn-dark"
          @click="$router.push({ name: 'users', query: { page: 1 } })"
          v-if="isAdmin || isAdminStorageValue === 'true'"
        >
          В лк
        </button>
        <div class="up-panel__logout">
          <img src="/icons/iconExit.webp" alt="logout" @click="logOut()" />
        </div>
      </div>
    </div>

    <div class="list">
      <div v-if="loadingList" class="state">Загрузка…</div>
      <div v-else-if="listError" class="state error">{{ listError }}</div>

      <div v-else>
        <!-- выбор лиги -->
        <div class="filter">
          <label for="league">Лига:</label>
          <select id="league" v-model="selectedLeagueName">
            <option disabled value="">Выберите лигу</option>
            <option
              v-for="l in leagues"
              :key="l.league_name"
              :value="l.league_name"
            >
              {{ l.league_name }}
            </option>
          </select>
        </div>

        <!-- карточки объединённых матчей -->
        <div
          v-for="cm in combinedMatches"
          :key="cm.name"
          class="match-card"
        >
          <!-- общий заголовок матча -->
          <button class="match-title" @click="toggleMatch(cm)">
            <span class="league">{{ selectedLeagueName }}</span>
            <span class="name">{{ cm.name }}</span>

            <span class="right-block">
              <span
                class="created-at"
                v-if="cm.fb?.created_at || cm.ob?.created_at"
              >
                {{ formatDateTime(cm.fb?.created_at || cm.ob?.created_at) }}
              </span>

              <span class="arrow">
                {{ openKey === getCardKey(cm) ? '▲' : '▼' }}
              </span>
            </span>
          </button>


          <transition name="fade">
            <div
              v-if="openKey === getCardKey(cm)"
              class="match-content"
            >
              <div class="two-sides">
                    <!-- левая сторона: FB -->
                    <div class="side side-fb" :style="{ background: '#d0deea'}">
                        <div
                        class="side-header"
                        >
                        fb.com
                        </div>

                        <!-- если нет FB-матча -->
                        <div v-if="!cm.fb" class="state">
                        Нет данных FB
                        </div>
                        <!-- если есть FB-матч -->
                        <template v-else>
                        <div v-if="rowLoading[cm.fb.id]" class="state">
                            Загрузка коэффициентов FB…
                        </div>
                        <div v-else-if="rowError[cm.fb.id]" class="state error">
                            {{ rowError[cm.fb.id] }}
                        </div>
                        <div v-else class="table-wrp">
                            <table class="table">
                            <colgroup>
                                <col class="col-server-time" />
                                <col class="col-score" />
                                <col class="col-1" />
                                <col class="col-x" />
                                <col class="col-2" />
                                <col class="col-total" />
                                <col class="col-tb" />
                                <col class="col-tm" />
                                <col class="col-h1" />
                                <col class="col-k1" />
                                <col class="col-h2" />
                                <col class="col-k2" />
                                <col class="col-time-game" />
                            </colgroup>
                            <thead>
                                <tr>
                                <th>Time</th>
                                <th>Score</th>
                                <th>1</th>
                                <th>X</th>
                                <th>2</th>
                                <th>H Cof.</th>
                                <th>H</th>
                                <th>A</th>
                                <th>A Cof.</th>
                                <th>O</th>
                                <th>Total</th>
                                <th>U</th>
                                <th>Server</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr
                                v-for="(r, i) in coeffByMatch[cm.fb.id] || []"
                                :key="r.id"
                                >
                                <td>{{ r.time_game ?? '-' }}</td>
                                <td class="divider">{{ r.score_game ?? '-' }}</td>
                                <td class="divider">
                                  <span
                                    :class="
                                      getDeltaClass(
                                        r.oneXtwo_home,
                                        (coeffByMatch[cm.fb.id] || [])[i + 1]?.oneXtwo_home
                                      )
                                    "
                                  >
                                    {{ r.oneXtwo_home ?? '-' }}
                                  </span>
                                </td>
                                <td>
                                  <span
                                    :class="
                                      getDeltaClass(
                                        r.oneXtwo_draw,
                                        (coeffByMatch[cm.fb.id] || [])[i + 1]?.oneXtwo_draw
                                      )
                                    "
                                  >
                                    {{ r.oneXtwo_draw ?? '-' }}
                                  </span>
                                </td>
                                <td>
                                  <span
                                    :class="
                                      getDeltaClass(
                                        r.oneXtwo_away,
                                        (coeffByMatch[cm.fb.id] || [])[i + 1]?.oneXtwo_away
                                      )
                                    "
                                  >
                                    {{ r.oneXtwo_away ?? '-' }}
                                  </span>
                                </td>
                                <td class="divider" >
                                  <span
                                    :class="
                                      getDeltaClass(
                                        r.handicap_bet_0,
                                        (coeffByMatch[cm.fb.id] || [])[i + 1]?.handicap_bet_0
                                      )
                                    "
                                  >
                                    {{ r.handicap_bet_0 ?? '-' }}
                                  </span>
                                </td>
                                <td class="cell-gray">{{ r.handicap_point_0 ?? '-' }}</td>
                                <td class="cell-gray">{{ r.handicap_point_1 ?? '-' }}</td>
                                <td>
                                  <span
                                    :class="
                                      getDeltaClass(
                                        r.handicap_bet_1,
                                        (coeffByMatch[cm.fb.id] || [])[i + 1]?.handicap_bet_1
                                      )
                                    "
                                  >
                                    {{ r.handicap_bet_1 ?? '-' }}
                                  </span>
                                </td>
                                <td class="divider">
                                  <span
                                    :class="
                                      getDeltaClass(
                                        r.total_bet_0,
                                        (coeffByMatch[cm.fb.id] || [])[i + 1]?.total_bet_0
                                      )
                                    "
                                  >
                                    {{ r.total_bet_0 ?? '-' }}
                                  </span>
                                </td>
                                <td class="cell-gray">{{ r.total_point ?? '-' }}</td>
                                <td>
                                  <span
                                    :class="
                                      getDeltaClass(
                                        r.total_bet_1,
                                        (coeffByMatch[cm.fb.id] || [])[i + 1]?.total_bet_1
                                      )
                                    "
                                  >
                                    {{ r.total_bet_1 ?? '-' }}
                                  </span>
                                </td>
                                <td class="divider">{{ r.server_time }}</td>
                                </tr>
                            </tbody>
                            </table>
                        </div>
                        </template>
                    </div>

                    <!-- правая сторона: OB -->
                    <div class="side side-ob" :style="{ background: '#ffffff' }">
                        <div
                        class="side-header"
                        >
                        akty.com
                        </div>

                        <!-- если нет OB-матча -->
                        <div v-if="!cm.ob" class="state">
                        Нет данных OB
                        </div>
                        <!-- если есть OB-матч -->
                        <template v-else>
                        <div v-if="rowLoading[cm.ob.id]" class="state">
                            Загрузка коэффициентов OB…
                        </div>
                        <div v-else-if="rowError[cm.ob.id]" class="state error">
                            {{ rowError[cm.ob.id] }}
                        </div>
                        <div v-else class="table-wrp">
                            <table class="table">
                            <colgroup>
                                <col class="col-server-time" />
                                <col class="col-score" />
                                <col class="col-1" />
                                <col class="col-x" />
                                <col class="col-2" />
                                <col class="col-total" />
                                <col class="col-tb" />
                                <col class="col-tm" />
                                <col class="col-h1" />
                                <col class="col-k1" />
                                <col class="col-h2" />
                                <col class="col-k2" />
                                <col class="col-time-game" />
                            </colgroup>
                            <thead>
                                <tr>
                                <th>Time</th>
                                <th>Score</th>
                                <th>1</th>
                                <th>X</th>
                                <th>2</th>
                                <th>H Cof.</th>
                                <th>H</th>
                                <th>A</th>
                                <th>A Cof.</th>
                                <th>O</th>
                                <th>Total</th>
                                <th>U</th>
                                <th>Server</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr
                                v-for="(r, i) in coeffByMatch[cm.ob.id] || []"
                                :key="r.id"
                                >
                                <td>{{ r.time_game ?? '-' }}</td>
                                <td class="divider" >{{ r.score_game ?? '-' }}</td>
                                <td class="divider">
                                  <span
                                    :class="
                                      getDeltaClass(
                                        r.oneXtwo_home,
                                        (coeffByMatch[cm.ob.id] || [])[i + 1]?.oneXtwo_home
                                      )
                                    "
                                  >
                                    {{ r.oneXtwo_home ?? '-' }}
                                  </span>
                                </td>
                                <td>
                                  <span
                                    :class="
                                      getDeltaClass(
                                        r.oneXtwo_draw,
                                        (coeffByMatch[cm.ob.id] || [])[i + 1]?.oneXtwo_draw
                                      )
                                    "
                                  >
                                    {{ r.oneXtwo_draw ?? '-' }}
                                  </span>
                                </td>
                                <td>
                                  <span
                                    :class="
                                      getDeltaClass(
                                        r.oneXtwo_away,
                                        (coeffByMatch[cm.ob.id] || [])[i + 1]?.oneXtwo_away
                                      )
                                    "
                                  >
                                    {{ r.oneXtwo_away ?? '-' }}
                                  </span>
                                </td>
                                <td class="divider">
                                  <span
                                    :class="
                                      getDeltaClass(
                                        r.handicap_bet_0,
                                        (coeffByMatch[cm.ob.id] || [])[i + 1]?.handicap_bet_0
                                      )
                                    "
                                  >
                                    {{ r.handicap_bet_0 ?? '-' }}
                                  </span>
                                </td>
                                <td class="cell-gray">{{ r.handicap_point_0 ?? '-' }}</td>
                                <td class="cell-gray">{{ r.handicap_point_1 ?? '-' }}</td>
                                <td>
                                  <span
                                    :class="
                                      getDeltaClass(
                                        r.handicap_bet_1,
                                        (coeffByMatch[cm.ob.id] || [])[i + 1]?.handicap_bet_1
                                      )
                                    "
                                  >
                                    {{ r.handicap_bet_1 ?? '-' }}
                                  </span>
                                </td>
                                <td class="divider">
                                  <span
                                    :class="
                                      getDeltaClass(
                                        r.total_bet_0,
                                        (coeffByMatch[cm.ob.id] || [])[i + 1]?.total_bet_0
                                      )
                                    "
                                  >
                                    {{ r.total_bet_0 ?? '-' }}
                                  </span>
                                </td>
                                <td class="cell-gray">{{ r.total_point ?? '-' }}</td>
                                <td>
                                  <span
                                    :class="
                                      getDeltaClass(
                                        r.total_bet_1,
                                        (coeffByMatch[cm.ob.id] || [])[i + 1]?.total_bet_1
                                      )
                                    "
                                  >
                                    {{ r.total_bet_1 ?? '-' }}
                                  </span>
                                </td>
                                <td class="divider">{{ r.server_time }}</td>
                                </tr>
                            </tbody>
                            </table>
                        </div>
                        </template>
                    </div>
                    </div>


              <div
                v-if="!cm.fb && !cm.ob"
                class="state"
              >
                Для этого матча нет коэффициентов
              </div>
            </div>
          </transition>
        </div>

        <div v-if="!combinedMatches.length" class="state">
          Для выбранной лиги пока нет матчей
        </div>
      </div>
    </div>
  </div>
</template>



<style scoped>
/* ===== Layout страницы ===== */
.archive-page {
  display: grid;
  gap: 12px;
  padding: 16px;
}

.list {
  display: grid;
  gap: 10px;
}

/* ===== Верхняя панель ===== */
.up-panel--wrp {
  width: calc(100vw - 36px);
  padding: 5px;
  margin: 20px auto 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-radius: 3px;
  background: linear-gradient(
    90deg,
    #d0deea 0%,
    #1f2b3e 40%,
    #1f2b3e 60%,
    #d0deea 100%
  );
}

.up-panel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  margin-left: calc(50% - 92px);
}

.up-panel p {
  color: #d0deea;
  font-family: Ubuntu;
  font-size: 16px;
  font-weight: 700;
}

.up-panel p .blue {
  color: #0094ff;
}

.up-panel p .white {
  color: #fff;
}

.up-panel__btns-wrp,
.up-panel__lk-btns--wrp {
  display: flex;
  align-items: center;
  gap: 8px;
}

.up-panel__lk-btns--wrp {
  justify-content: flex-end;
  gap: 10px;
}

.up-panel__logout {
  background: #fff;
  display: flex;
  align-items: center;
  border-radius: 3px;
  cursor: pointer;
}

/* ===== Кнопки ===== */
.btn {
  border-radius: 3px;
  background: #fff;
  color: #1f2b3e;
  font-family: Ubuntu;
  font-size: 16px;
  font-weight: 500;
  line-height: normal;
  text-align: center;
  padding: 11px 28px;
  cursor: pointer;
  border: none;
}

.btn-dark {
  color: #fff;
  background: #1f2b3e;
}

.up-panel__btns-wrp .btn,
.up-panel__lk-btns--wrp .btn {
  font-size: 14px;
  padding: 3px 10px;
  width: fit-content;
}

/* ===== Фильтр лиги ===== */
.filter {
  margin: 12px 2px;
  display: flex;
  align-items: center;
  gap: 8px;
  color: #d0deea;
  font-family: Ubuntu;
}

.filter select {
  padding: 4px 8px;
  border-radius: 4px;
  border: 1px solid #3e576c;
  background: #d0deea;
  color: #0f1624;
}

/* ===== Карточка матча ===== */
.match-card {
  border-radius: 3px;
  overflow: hidden;
  background: #d0deea;
  margin-bottom: 8px;
  padding: 5px;
}

.match-title {
  position: relative;
  width: 100%;
  display: grid;
  grid-template-columns: 1fr 2fr auto; /* теперь три колонки */
  gap: 8px;
  align-items: center;
  padding: 10px 12px;
  background: #d0deea;
  color: #1f2b3e;
  font-weight: 700;
  cursor: pointer;
  border: none;
  text-align: left;
}

.right-block {
  display: flex;
  align-items: center;
  gap: 30px;
  justify-content: flex-end;
}

.match-title .league {
  opacity: 0.8;
  font-weight: 700;
  font-size: 16px;
}

.match-title .name {
  opacity: 0.8;
  font-weight: 500;
  font-size: 16px;
}

.created-at {
  font-size: 16px;
  font-weight: 500;
  opacity: 0.8;
}

.arrow {
  padding: 6px 4px;
  border-radius: 3px;
  background: #f9f9f9;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  line-height: 1;
}

.match-content {
  padding: 12px;
  background: #0f1624;
}

/* ===== Общее состояние ===== */
.state {
  padding: 12px;
  text-align: center;
  color: #000;
  font-family: Ubuntu;
}

.state.error {
  color: #ffb3b8;
}

/* ===== Две стороны (FB / OB) ===== */
.two-sides {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.side {
  border: 1px solid #3e576c;
  border-radius: 4px;
  overflow: hidden;
  background: transparent;
}

.side-header {
  padding: 6px 8px;
  font-weight: 700;
  text-align: center;
  color: #d0deea;
  font-size: 16px;
  background: #1f2b3e;
}

/* FB — голубой фон строк, OB — белый */
.side-fb .table td {
  background: #d0deea;
  color: #1f2b3e;
}

.side-ob .table td {
  background: #ffffff;
  color: #1f2b3e;
}

.side-fb .table td.cell-gray,
.side-ob .table td.cell-gray {
  background-color: #1F2B3E;
  color: #CCE7FF;
}

/* ===== Таблица коэффициентов ===== */
.table-wrp {
  overflow: auto;
}

.table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  font-family: Ubuntu;
  border-radius: 3px;
  background: #fff;
  border: 2px solid #1f2b3e;
  color: #1f2b3e;
}

.table th,
.table td {
  box-sizing: border-box;
  padding: 7px;
  min-width: 0;
  text-align: center;
  white-space: nowrap;
  border-right: 1px solid #1f2b3e;
  border-bottom: 1px solid #3e576c;
}

.table th:last-child,
.table td:last-child {
  border-right: 0;
}

/* Шапка таблицы */
.table thead th {
  background-color: #223449;
  color: #fff;
  font-weight: 700;
  font-size: 11px;
  text-transform: uppercase;
  border-bottom: 2px solid #3e576c;
}

/* Ширины колонок */
.col-server-time  { width: 110px; }
.col-score        { width: 60px; }
.col-1,
.col-x,
.col-2            { width: 60px; }
.col-total        { width: 70px; }
.col-tb,
.col-tm           { width: 60px; }
.col-h1,
.col-h2           { width: 70px; }
.col-k1,
.col-k2           { width: 70px; }
.col-time-game    { width: 80px; }

/* Разделительная колонка (если понадобится) */
td.divider {
  border-left: 3px solid #000;
}

/* ===== Анимация раскрытия ===== */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.18s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
.up {
  color: #e53935;
}

.down {
  color: #1e8e3e;
}

</style>
