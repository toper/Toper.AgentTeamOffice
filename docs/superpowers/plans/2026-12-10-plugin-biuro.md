# Plugin „biuro” z samorejestracją – plan implementacji

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Cel:** kolega instaluje plugin Claude Code `biuro` z firmowego repozytorium pluginów, podaje imię i od następnej sesji jego agenci są w biurze – bez pracy admina; do tego jednorazowy link logowania z Claude Code i wspólne konto tylko do podglądu.

**Architektura:** serwer dostaje konta „z pluginu” (bez hasła), anonimową rejestrację `POST /api/v1/enroll` chronioną kodem zespołu `ATO_ENROLL_CODE`, automatyczny przydział biurka, zmianę imienia i link logowania (Bearer klucz), a także konto podglądu z konfiguracji (rola `viewer`, bez rekordu w bazie). Skrypty `hooks/ato-hook.*` w repozytorium aplikacji dostają tryb pluginu (aktywny tylko przy `CLAUDE_PLUGIN_DATA`): rejestracja przy SessionStart, klucz w katalogu danych pluginu, obsługa 401, polecenia `open` i `name`. Plugin w firmowym repozytorium pluginów jest cienką powłoką: `plugin.json` z `userConfig`, `hooks.json`, dwa polecenia i kopia 1:1 skryptów (`tools/Sync-PluginHooks.ps1`).

**Tech Stack:** .NET 10 (Minimal API, EF Core SQLite, RateLimiter), xUnit + `Microsoft.AspNetCore.Mvc.Testing`; Vue 3 + TypeScript, Pinia, vue-router, Vitest; Windows PowerShell 5.1 / bash + curl (+ jq lub python3); plugin Claude Code (`plugin.json`, `hooks/hooks.json`, `commands/*.md`), testy `Test-*.ps1` (pwsh, bez dodatkowych modułów).

**Spec:** [docs/superpowers/specs/2026-12-10-plugin-biuro-design.md](../specs/2026-12-10-plugin-biuro-design.md)

## Global Constraints

**Wszystkie zadania**
- Wykonanie subagent-driven: jedno zadanie = jedna gałąź = jeden PR z review GitHub Copilota; przed merge odnieść się do każdej uwagi Copilota.
- Git zawsze z `-c safe.directory=J:/AI/ClaudeCodeVisualTown` (w klonie pluginów analogicznie z jego ścieżką).
- Zero atrybucji AI: żadnych „Generated with”, `Co-Authored-By`, wzmianek o Claude/Copilocie w commitach, PR-ach, plikach.
- Repozytorium aplikacji jest **publiczne**: w kodzie, testach, README, planie, commitach i PR-ach nie może być adresu wdrożenia, nazw hostów, wartości kodu zespołu, danych konta podglądu, nazwy firmowego repozytorium pluginów ani nazwy firmy. Repozytorium pluginów nazywamy „firmowe repozytorium pluginów”, jego marketplace `<marketplace>`. W testach tylko wartości wygenerowane w teście.
- Nic z `secrets/` nie jest czytane ani commitowane.
- Allowlista zdarzeń i pól payloadu bez zmian (łącznie z `ATO_SEND_TITLE`); prompty, ścieżki, polecenia i treść narzędzi nigdy nie opuszczają komputera.
- Ścieżka ręczna (konta z hasłem, klucze z profilu, hooki w `settings.json`) działa jak dziś; brak nowych zmiennych = zachowanie jak dziś.
- UI i komunikaty po polsku.

**Serwer**
- `ATO_ENROLL_CODE` pusty/brak → `POST /api/v1/enroll` odpowiada 404. Porównanie kodu w czasie stałym.
- Imię (`displayName`) 1–100 znaków po normalizacji; tożsamość = imię bez rozróżniania wielkości liter, tylko wśród kont z pluginu.
- Konto z pluginu: `IsPluginAccount = true`, `PasswordHash = ""`, nigdy admin, nie loguje się hasłem.
- Link logowania: `<baza>/login/link#<token>`, token losowy, ważny 2 minuty, jednorazowy, w pamięci serwera; token nigdy w query stringu ani w logach.
- Konto podglądu: `ATO_VIEWER_LOGIN` + `ATO_VIEWER_PASSWORD`, obie wymagane (jedna pusta = brak konta podglądu); rola `viewer`; bez minimalnej długości hasła; zmiana konfiguracji unieważnia sesje viewera.
- Odpowiedzi błędów nowych endpointów: `{ "error": "bad_code" | "blocked" | "name_taken" }` (pozostałe kody bez treści).

**Skrypty hooków**
- Gwarancje bez zmian: allowlista pól, cały skrypt ≤ 4,5 s (Claude Code daje 5 s), kod wyjścia 0, klucz tylko po HTTPS (http tylko do localhost/127.0.0.1/::1), brak przekierowań, git z limitem 1 s.
- `ato-hook.ps1` musi zostać czystym ASCII (Windows PowerShell 5.1 czyta pliki bez BOM w stronie kodowej ANSI): polskie znaki w komunikatach budować z `[char]0x...`; wyjście zawsze UTF-8 bez BOM.
- Tryb pluginu włącza wyłącznie niepusta `CLAUDE_PLUGIN_DATA`; bez niej skrypt zachowuje się bajt w bajt jak dziś.
- Konfiguracja ręczna ma pierwszeństwo: w trybie pluginu ustawione `ATO_URL` lub `ATO_KEY` → koniec bez sieci i bez wyjścia.
- Link logowania nigdy nie trafia na stdout/stderr (wyjście trafia do kontekstu modelu).

**Plugin (firmowe repozytorium pluginów, Task 5)**
- Treści po polsku. Plugin w `plugins/biuro/`, manifest `.claude-plugin/plugin.json` z `"name": "biuro"`; `version` podbijane przy każdej zmianie.
- Wpis w głównym `.claude-plugin/marketplace.json`: `{ "name": "biuro", "source": "./plugins/biuro", "description": "..." }`.
- Każdy `scripts/Test-*.ps1` uruchamia `tests/Invoke-AllTests.ps1` (pwsh): kod wyjścia 0 przy sukcesie, katalogi tymczasowe, bez sieci poza lokalnymi listenerami.
- Sekcja o pluginie w README tego repozytorium.
- Zmiany przez PR do `main`; **PR powstaje dopiero po wyraźnej zgodzie użytkownika w czacie** (bramka).
- Praca w lokalnym klonie, którego ścieżkę podaje kontroler przy wykonaniu: `<KLON_PLUGINOW>`. Adres serwera i kod zespołu do `config.json` też podaje kontroler – tylko do repozytorium pluginów.
- Fakty o pluginach (dokumentacja 2026-12-10): hooki w `hooks/hooks.json` (klucz główny `"hooks"`, kształt jak w `settings.json`), `${CLAUDE_PLUGIN_ROOT}`; forma exec `{"type":"command","command":"powershell.exe","args":[...]}`; `onFailure: "continue"`; `timeout` w sekundach; `userConfig` (`type/title/description/required/default/sensitive`) → env `CLAUDE_PLUGIN_OPTION_<KLUCZ>`; `CLAUDE_PLUGIN_DATA`; `commands/<nazwa>.md` → `/biuro:<nazwa>`; `systemMessage` w JSON-owym wyjściu hooka; `claude plugin configure --values-stdin` traktować jako best-effort; test lokalny `claude --plugin-dir ./plugins/biuro`.

## Review Focus

1. **Viewer na ścieżkach z `int.Parse(NameIdentifier)`** (`/api/profile/*`, `/hooks/{file}`, `/api/admin/*`, `/api/auth/me`): oczekiwane 403 (a `/me` 200 z danymi viewera), nigdy 500. Test `Viewer_gets_403_not_500_everywhere` w Task 3.
2. **Normalizacja imienia przy rejestracji** (wielkość liter, spacje na brzegach i podwójne w środku, NFC vs NFD „Zażółć”, znaki sterujące) i kolizja z kontem z hasłem/adminem (także nieaktywnym): ta sama osoba trafia na to samo konto, konto z hasłem zawsze daje 409. Testy `Enroll_name_matching_ignores_case_whitespace_and_unicode_form` i `Enroll_collides_with_inactive_password_account` w Task 1.
3. **Token linku użyty drugi raz, po 2 min, albo przekazany w query stringu**: 401, a adres z serwera ma token wyłącznie po `#`; strona SPA usuwa fragment z paska adresu przed wysłaniem. Testy w Task 2 (`Login_link_is_single_use`, `Login_link_expires_after_2_minutes`, `Login_link_url_carries_token_only_in_fragment`, Vitest `takeLinkToken`).
4. **Serwer niedostępny lub zawieszony przy rejestracji** (SessionStart w trybie `enroll`): kod 0, puste wyjście, ≤ 5 s; zdarzenia bez klucza nie dotykają sieci. Testy `Enroll_exits_0_within_5s_when_server_hangs`, `Event_without_key_file_sends_nothing` w Task 4.
5. **Windows PowerShell 5.1 a pwsh i polskie znaki**: skrypt ps1 czysto ASCII, a `systemMessage`/komunikaty z polskimi literami docierają jako poprawny UTF-8 przy uruchomieniu przez `powershell.exe` (5.1). Testy `Ps1_is_pure_ascii` i asercje na „Zażółć” w Task 4; uruchomienie przez `powershell.exe` w `Test-BiuroPlugin.ps1` (Task 5).

---

## Struktura plików

```
src/Toper.AgentTeamOffice.Web/
  Data/User.cs                         # + IsPluginAccount
  Data/Migrations/*_AddPluginAccount.cs
  OfficeOptions.cs                     # + EnrollCode, ViewerLogin, ViewerPassword
  Office/DeskAllocator.cs              # NOWY: jedna funkcja „przydziel biurko”
  Plugin/PluginNames.cs                # NOWY: normalizacja imienia i wyszukiwanie po kluczu imienia
  Plugin/PluginAccountService.cs       # NOWY: rejestracja i zmiana imienia (singleton z bramką)
  Plugin/PluginEndpoints.cs            # NOWY: /api/v1/enroll, /api/v1/me/name, /api/v1/login-link
  Auth/BearerAuth.cs                   # NOWY: wspólne uwierzytelnienie kluczem (wyjęte z Ingest)
  Auth/LoginLinkStore.cs               # NOWY: tokeny linków w pamięci
  Auth/ViewerAccount.cs                # NOWY: konto podglądu z konfiguracji
  Auth/AuthEndpoints.cs  Auth/RateLimits.cs  Admin/AdminEndpoints.cs
  Profile/ProfileEndpoints.cs  Ingest/IngestEndpoints.cs  Program.cs
tests/Toper.AgentTeamOffice.Tests/
  EnrollTests.cs  PluginAccountTests.cs  LoginLinkTests.cs  ViewerTests.cs   # NOWE
  HookPluginModeTests.cs  SyncPluginHooksTests.cs                         # NOWE
  HookScriptRunner.cs  TestUsers.cs  AdminTests.cs  ProfileTests.cs
hooks/ato-hook.ps1  hooks/ato-hook.sh
tools/Sync-PluginHooks.ps1                                                # NOWY
frontend/src/
  loginLink.ts  views/LoginLinkView.vue                                   # NOWE
  router.ts  routerGuard.ts  stores/auth.ts  api/types.ts  api/admin.ts
  admin/adminLogic.ts  views/AdminView.vue  views/ProfileView.vue  components/TopBar.vue
frontend/tests/ admin.test.ts  auth.test.ts  loginLink.test.ts
deploy/docker-compose.yml  README.md

<KLON_PLUGINOW>/                                                          # Task 5
  .claude-plugin/marketplace.json  README.md
  plugins/biuro/.claude-plugin/plugin.json  plugins/biuro/hooks/hooks.json
  plugins/biuro/config.json  plugins/biuro/commands/otworz.md  plugins/biuro/commands/imie.md
  plugins/biuro/scripts/ato-hook.ps1  plugins/biuro/scripts/ato-hook.sh  plugins/biuro/scripts/Test-BiuroPlugin.ps1
```

Polecenia testów: serwer `dotnet test tests/Toper.AgentTeamOffice.Tests --filter "FullyQualifiedName~<Klasa>"`, frontend `npm --prefix frontend test -- <plik>` i `npm --prefix frontend run typecheck`.

---

### Task 1: Konta z pluginu, rejestracja i biurko z automatu

**Files:**
- Modify: `src/Toper.AgentTeamOffice.Web/Data/User.cs`, `Data/AppDbContext.cs` (bez zmian indeksów), `OfficeOptions.cs`, `Auth/RateLimits.cs`, `Auth/AuthEndpoints.cs` (logowanie hasłem), `Admin/AdminEndpoints.cs`, `Program.cs`
- Create: `Data/Migrations/<ts>_AddPluginAccount.cs` (+ Designer, snapshot – przez `dotnet ef migrations add AddPluginAccount`), `Office/DeskAllocator.cs`, `Plugin/PluginNames.cs`, `Plugin/PluginAccountService.cs`, `Plugin/PluginEndpoints.cs`
- Modify (frontend): `frontend/src/api/types.ts`, `frontend/src/admin/adminLogic.ts`, `frontend/src/views/AdminView.vue`
- Modify (docs): `README.md` (tabela zmiennych + uwagi o ryzyku), `deploy/docker-compose.yml`
- Test: `tests/Toper.AgentTeamOffice.Tests/EnrollTests.cs`, `AdminTests.cs`, `AuthTests.cs`, `OfficeOptionsTests.cs`, `frontend/tests/admin.test.ts`

**Interfaces:**
- Produces:
  - `User.IsPluginAccount : bool` (domyślnie `false`), migracja `AddPluginAccount` (kolumna `INTEGER NOT NULL DEFAULT 0`).
  - `OfficeOptions.EnrollCode : string?` z `ATO_ENROLL_CODE` (przez `Blank`).
  - `public static class DeskAllocator { public static Task<int?> LowestFreeAsync(AppDbContext db, int deskCount); }` – najniższy numer 1..deskCount niezajęty przez żadne konto, `null` gdy brak.
  - `public static class PluginNames { public const int MaxLength = 100; public static bool TryNormalize(string? raw, out string name, out string key); public static Task<List<User>> FindByKeyAsync(AppDbContext db, string key); }` – `name`: NFC, przycięte, ciągi białych znaków zwinięte do jednej spacji, odrzucone znaki sterujące (`char.IsControl`), długość 1..100; `key = name.Normalize(NormalizationForm.FormKC).ToLowerInvariant()`. `FindByKeyAsync` ładuje konta (zespół ~10 osób) i porównuje `key` z kluczem `DisplayName` każdego konta (śledzone encje).
  - `public enum EnrollStatus { Created, KeyAdded, NameTaken, Blocked }`, `public sealed record EnrollOutcome(EnrollStatus Status, string? Key = null, string? DisplayName = null, int? Desk = null);`
  - `public sealed class PluginAccountService(IServiceScopeFactory scopes, ApiKeyService keys, UserDirectory directory, IOfficeSink sink, OfficeOptions options, TimeProvider time)` (singleton, `SemaphoreSlim(1,1)` serializuje rejestrację i – w Task 2 – zmianę imienia): `public Task<EnrollOutcome> EnrollAsync(string name, string key, string? machine);` oraz `public static string KeyName(string? machine)` (przycięte, bez znaków sterujących, max 40 znaków; puste → `"plugin"`).
  - `public static class PluginEndpoints { public sealed record EnrollRequest(string? Code, string? DisplayName, string? Machine); public static IEndpointRouteBuilder MapPluginEndpoints(this IEndpointRouteBuilder app); }`
  - `RateLimits.Enroll = "enroll"` (okno stałe 10/min na IP); `RateLimits.SmallBodyPaths` – zbiór ścieżek z limitem treści `MaxLoginBodyBytes` (start: `/api/auth/login`, `/api/v1/enroll`; Task 2 dopisze `/api/auth/login-link`, `/api/v1/me/name`).
  - `GET /api/admin/users` i `GET /api/admin/keys`: nowe pole `isPluginAccount`.
  - Frontend: `AdminUser.isPluginAccount: boolean`, `AdminKey.isPluginAccount: boolean`; w `adminLogic.ts`: `export function usersWithoutDesk(users: readonly AdminUser[]): AdminUser[]` (aktywni bez biurka, po `id`) i `export function revokeKeyConfirmText(k: AdminKey): string`.

- [ ] **Step 1: Napisz testy** w `EnrollTests.cs` (aplikacja z `ATO_ENROLL_CODE` = wartość losowa z testu, `ATO_DESK_COUNT=2` gdzie trzeba; pomocnik `PostEnrollAsync(client, code, name, machine)`):
  - `Enroll_disabled_without_code_returns_404` – `TestUsers.NewApp()` bez kodu → 404.
  - `Enroll_with_wrong_or_empty_code_returns_403_bad_code` – `{ "error": "bad_code" }`; 31. zła próba z tego IP w minucie → 429 (`FailedAuthLimiter`).
  - `Enroll_creates_plugin_account_with_lowest_free_desk` – biurko 1 zajęte przez `AddUserAsync(..., desk: 1)` → 201, `desk == 2`, `key` zaczyna się od `ato_`, w bazie `IsPluginAccount`, `PasswordHash == ""`, `!IsAdmin`, `Login` zaczyna się od `plugin-`; klucz działa na `POST /api/v1/events` (202); `UserDirectory.IsVisible`.
  - `Enroll_without_free_desk_creates_account_without_desk` – `ATO_DESK_COUNT=1`, biurko zajęte → 201, `desk == null`, konto nie jest widoczne w `UserDirectory`.
  - `Enroll_same_name_adds_key_to_same_account` – druga rejestracja `"anna"` z `machine: "laptop-2"` → 201, ten sam `UserId`, dwa aktywne klucze, nazwa drugiego `"laptop-2"`, biurko bez zmian.
  - `Enroll_name_matching_ignores_case_whitespace_and_unicode_form` (Review Focus 2) – `"  Zażółć   Gęśl "` (NFD) i potem `"zażółć gęśl"` (NFC) → jedno konto, `DisplayName == "Zażółć Gęśl"` (NFC); nazwa ze znakiem `\u0007` → 400; 101 znaków → 400; pusta → 400.
  - `Enroll_collides_with_password_account_and_admin` – `"admin"` (seedowany admin) i nazwa konta z hasłem → 409 `{ "error": "name_taken" }`, liczba kluczy tych kont bez zmian.
  - `Enroll_collides_with_inactive_password_account` (Review Focus 2) – nieaktywne konto z hasłem → 409.
  - `Enroll_blocked_plugin_account_returns_403_blocked` – konto z pluginu ustawione przez admina `IsActive=false` → 403 `{ "error": "blocked" }`.
  - `Enroll_is_rate_limited_per_ip` – 11. poprawne zgłoszenie w minucie → 429.
  - `Enroll_body_over_4096_bytes_returns_413`.
  - W `AuthTests.cs`: `Plugin_account_cannot_log_in_with_password` – login wygenerowanego konta z pustym hasłem i z dowolnym hasłem → 401.
  - W `AdminTests.cs`: `Admin_cannot_make_plugin_account_admin` (PUT `isAdmin: true` → 400), `Admin_cannot_reset_plugin_account_password` (400), `Admin_rename_of_plugin_account_to_taken_name_returns_409`, `Admin_lists_isPluginAccount_on_users_and_keys`.
  - W `OfficeOptionsTests.cs`: `EnrollCode_blank_is_null`.
  - W `frontend/tests/admin.test.ts`: `usersWithoutDesk_returns_active_users_without_desk_only`; `revokeKeyConfirmText_for_plugin_key_says_block_the_account` (tekst zawiera „wymusi ponowną rejestrację” i „zablokuj konto”); dla klucza zwykłego dotychczasowy tekst `Unieważnić klucz „<nazwa>” użytkownika <imię>?`.
- [ ] **Step 2: Uruchom** `dotnet test ... --filter "FullyQualifiedName~EnrollTests|FullyQualifiedName~AdminTests|FullyQualifiedName~AuthTests|FullyQualifiedName~OfficeOptionsTests"` i `npm --prefix frontend test -- admin` → FAIL (404 / brak symboli).
- [ ] **Step 3: Model i migracja.** Dodaj `IsPluginAccount`, uruchom `dotnet tool restore` i `dotnet ef migrations add AddPluginAccount --project src/Toper.AgentTeamOffice.Web --output-dir Data/Migrations`.
- [ ] **Step 4: `OfficeOptions.EnrollCode`, `DeskAllocator.LowestFreeAsync`, `PluginNames`.**
- [ ] **Step 5: `PluginAccountService.EnrollAsync`.** Pod bramką: `FindByKeyAsync` → jakiekolwiek konto bez `IsPluginAccount` → `NameTaken`; konto z pluginu nieaktywne → `Blocked`; aktywne → `KeyAdded` (nowy klucz `keys.CreateAsync(user.Id, KeyName(machine))`); brak → nowe konto: `Login = "plugin-" + 12 znaków [a-z0-9]` (`RandomNumberGenerator.GetString`), `DisplayName = name`, `PasswordHash = ""`, `Color` z 10-elementowej palety stałej w klasie (indeks = liczba kont % 10; kolory czytelne w obu motywach, wybór implementera), `Desk = LowestFreeAsync`, `CreatedAt = time.GetUtcNow()`. Na `DbUpdateException` (wyścig o biurko z adminem) jedna ponowna próba z nowym `LowestFreeAsync`. Po utworzeniu: `directory.ReloadAsync()` i `UserUpdated` przez `sink`, gdy widoczny.
- [ ] **Step 6: Endpoint `POST /api/v1/enroll`** w `PluginEndpoints` (`AllowAnonymous`, `RequireRateLimiting(RateLimits.Enroll)`): kolejno `EnrollCode is null` → 404; `failedAuth.IsBlocked(ip)` → 429; kod porównany `CryptographicOperations.FixedTimeEquals` na SHA-256 obu stron, zły/pusty → `TryConsumeFailedAuth` → 403 `bad_code` albo 429; `TryNormalize` false → 400; wynik serwisu → 201 `{ key, displayName, desk }` / 409 `name_taken` / 403 `blocked`. Rozszerz middleware `UseLoginRateLimitKey` (nazwa bez zmian) tak, by limit 4096 B obejmował `SmallBodyPaths`, a wyciąganie loginu dalej tylko `/api/auth/login`. Zarejestruj serwis i `MapPluginEndpoints()` w `Program.cs`.
- [ ] **Step 7: Logowanie i admin.** `/api/auth/login`: `user.IsPluginAccount` → 401 przed weryfikacją hasła. Admin PUT: `IsPluginAccount && body.IsAdmin` → 400; dla konta z pluginu imię przez `PluginNames.TryNormalize` i kolizja `FindByKeyAsync` (inne konto) → 409. Reset hasła konta z pluginu → 400. Listy z `IsPluginAccount`.
- [ ] **Step 8: Frontend admina.** Typy, `usersWithoutDesk`, `revokeKeyConfirmText`; w `AdminView.vue`: oznaczenie „z pluginu” przy imieniu, sekcja „Bez biurka” (lista z `usersWithoutDesk`, pusta → „Wszyscy mają biurka.”), ukryte pole „Admin” i „Resetuj hasło” dla kont z pluginu, `confirm(revokeKeyConfirmText(k))`, stała informacja nad tabelą kluczy: „Unieważnienie klucza z pluginu tylko wymusza ponowną rejestrację. Żeby odciąć osobę, zablokuj jej konto.”
- [ ] **Step 9: Dokumentacja.** README: wiersz `ATO_ENROLL_CODE` (kod zespołu dla pluginu, losowy, tylko w sekretach wdrożenia; pusty = rejestracja wyłączona) i akapit o ryzyku: dwie osoby z tym samym imieniem trafiają na jedno konto; kto zna kod, może dostać klucz do istniejącego konta z pluginu; unieważnienie klucza ≠ blokada. Compose: `ATO_ENROLL_CODE: ${ATO_ENROLL_CODE:-}` z komentarzem.
- [ ] **Step 10: Uruchom** testy z kroku 2 oraz cały `dotnet test` i `npm --prefix frontend test && npm --prefix frontend run typecheck` → PASS.
- [ ] **Step 11: Commit** `feat: konta z pluginu, rejestracja kodem zespołu i biurko z automatu`, push, PR, review Copilota.

---

### Task 2: Zmiana imienia, jednorazowy link logowania i profil konta z pluginu

**Files:**
- Create: `src/Toper.AgentTeamOffice.Web/Auth/BearerAuth.cs`, `Auth/LoginLinkStore.cs`, `frontend/src/loginLink.ts`, `frontend/src/views/LoginLinkView.vue`
- Modify: `Plugin/PluginAccountService.cs`, `Plugin/PluginEndpoints.cs`, `Ingest/IngestEndpoints.cs`, `Auth/AuthEndpoints.cs`, `Auth/RateLimits.cs`, `Profile/ProfileEndpoints.cs`, `Program.cs`, `frontend/src/router.ts`, `frontend/src/routerGuard.ts`, `frontend/src/stores/auth.ts`, `frontend/src/api/types.ts`, `frontend/src/views/ProfileView.vue`
- Test: `tests/Toper.AgentTeamOffice.Tests/PluginAccountTests.cs`, `LoginLinkTests.cs`, `ProfileTests.cs`, `frontend/tests/loginLink.test.ts`, `frontend/tests/auth.test.ts`

**Interfaces:**
- Consumes: `PluginAccountService`, `PluginNames.TryNormalize/FindByKeyAsync`, `User.IsPluginAccount`, `RateLimits.SmallBodyPaths` (Task 1).
- Produces:
  - `public static class BearerAuth { public static Task<ResolvedKey?> AuthenticateAsync(HttpContext ctx, ApiKeyService keys); }` – logika wyjęta z `IngestEndpoints.AuthenticateAsync` (Ingest przechodzi na nią).
  - `public enum RenameStatus { Renamed, NotPluginAccount, NameTaken }`; `PluginAccountService.RenameAsync(int userId, string name, string key) : Task<RenameStatus>` (pod tą samą bramką; po zmianie `directory.ReloadAsync()` i `UserUpdated`).
  - `PUT /api/v1/me/name` (Bearer, polityka `RateLimits.Ingest`) treść `{ displayName }` → 200 `{ displayName }` | 400 | 401 | 403 (konto z hasłem) | 409 `name_taken`.
  - `public sealed class LoginLinkStore(TimeProvider time)` (singleton): `public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(2); public string Issue(int userId); public int? Redeem(string? token);` – token = base64url z 32 losowych bajtów, `ConcurrentDictionary` + `TryRemove` (jednorazowość), wygasłe usuwane przy okazji.
  - `POST /api/v1/login-link` (Bearer, `RateLimits.Ingest`) → 200 `{ url }`, `url = <ATO_PUBLIC_URL bez końcowego / albo scheme://host z żądania>/login/link#<token>`; 403 dla konta z hasłem. Nieudane uwierzytelnienie liczy się do `FailedAuthLimiter` jak w ingest.
  - `POST /api/auth/login-link` (anonimowy, `RateLimits.Login`) treść `{ token }` → 204 + ciasteczko (`AuthEndpoints.SignInAsync`) | 401 (nieważny, zużyty, wygasły, konto nieaktywne lub nie z pluginu).
  - `/api/auth/me` zwraca dodatkowo `isPluginAccount`.
  - Frontend: `Me.isPluginAccount: boolean`; `export function takeLinkToken(hash: string): string | null` w `loginLink.ts` (`'#abc'` → `'abc'`, puste/`'#'` → `null`, akceptuje tylko `[A-Za-z0-9_-]{16,128}`); `auth.loginWithLink(token: string): Promise<void>` (jak `login`: podbija `generation`, czyści `loggedOut`, woła `fetchMe`); trasa `{ path: '/login/link', component: LoginLinkView, meta: { public: true, linkLogin: true } }`; `RouteMeta.linkLogin?: boolean`.

- [ ] **Step 1: Napisz testy.**
  - `PluginAccountTests.cs`: `Rename_changes_display_name_in_place_and_broadcasts` (biurko, klucze i sesje zostają; delta `UserUpdated` z nowym imieniem przez podstawiony `IOfficeSink` albo `OfficeBroadcaster`); `Rename_to_name_of_password_account_or_other_plugin_account_returns_409`; `Rename_to_own_name_in_other_case_is_allowed`; `Rename_for_password_account_returns_403`; `Rename_with_revoked_key_returns_401`; `Rename_validation_matches_enroll` (101 znaków → 400).
  - `LoginLinkTests.cs`: `Login_link_url_carries_token_only_in_fragment` (Review Focus 3: `url` zawiera `/login/link#`, nie zawiera `?`, token 43 znaki base64url); `Login_link_signs_in_plugin_account` (POST token → 204, potem `/api/auth/me` 200 z `isPluginAccount: true`, `isAdmin: false`); `Login_link_is_single_use` (drugie użycie → 401); `Login_link_expires_after_2_minutes` (`app.Time.Advance(2 min + 1 s)` → 401); `Login_link_denied_for_password_account` (403); `Login_link_for_blocked_account_fails` (blokada między wydaniem a użyciem → 401); `Login_link_garbage_token_returns_401`.
  - `ProfileTests.cs`: `Plugin_account_can_list_and_revoke_own_keys` (200/204); `Plugin_account_cannot_create_keys_change_password_or_get_hook_config` (403 ×3).
  - `frontend/tests/loginLink.test.ts`: `takeLinkToken_reads_fragment`, `takeLinkToken_rejects_empty_and_malformed`.
  - `frontend/tests/auth.test.ts`: `loginWithLink_posts_token_and_loads_me` (fetch zamockowany: POST `/api/auth/login-link` z `{ token }`, potem `/api/auth/me`); `guard_allows_link_route_even_when_logged_in`.
- [ ] **Step 2: Uruchom** `dotnet test ... --filter "FullyQualifiedName~PluginAccountTests|FullyQualifiedName~LoginLinkTests|FullyQualifiedName~ProfileTests"` i `npm --prefix frontend test -- loginLink auth` → FAIL.
- [ ] **Step 3: `BearerAuth`** i przepięcie `IngestEndpoints` (testy ingest bez zmian przechodzą).
- [ ] **Step 4: `RenameAsync` i `PUT /api/v1/me/name`**; dopisz ścieżkę do `SmallBodyPaths`.
- [ ] **Step 5: `LoginLinkStore`, `POST /api/v1/login-link`, `POST /api/auth/login-link`**; dopisz `/api/auth/login-link` do `SmallBodyPaths`; `isPluginAccount` w `/me`.
- [ ] **Step 6: Ograniczenia profilu** – w `ProfileEndpoints` pomocnik sprawdzający `IsPluginAccount` zalogowanego; POST `/keys`, `/password`, `/hook-config` → 403 dla konta z pluginu.
- [ ] **Step 7: Frontend.** `takeLinkToken`, `loginWithLink`, `routerGuard`: dla `to.meta.linkLogin` zawsze `true`. `LoginLinkView.vue`: przy montowaniu `const token = takeLinkToken(location.hash)`, od razu `history.replaceState(null, '', '/login/link')` (fragment znika z paska i historii), potem `loginWithLink` → `router.replace('/')`; brak tokenu lub 401 → komunikat „Link wygasł, wygeneruj nowy w Claude Code” i link „Zaloguj się hasłem” do `/login`; inny błąd → `serverUnavailableMessage`. `ProfileView.vue` dla `auth.me.isPluginAccount`: bez sekcji „Zmiana hasła”, bez przycisku nowego klucza i konfiguracji hooków; nad listą kluczy zdanie „Konto z pluginu biuro: klucze wydaje plugin, tu możesz je unieważnić.”
- [ ] **Step 8: Uruchom** testy z kroku 2, cały `dotnet test`, `npm --prefix frontend test && npm --prefix frontend run typecheck` → PASS.
- [ ] **Step 9: Commit** `feat: zmiana imienia, jednorazowy link logowania i profil konta z pluginu`, push, PR, review Copilota.

---

### Task 3: Konto tylko do podglądu

**Files:**
- Create: `src/Toper.AgentTeamOffice.Web/Auth/ViewerAccount.cs`
- Modify: `OfficeOptions.cs`, `Auth/AuthEndpoints.cs`, `Profile/ProfileEndpoints.cs`, `frontend/src/api/types.ts`, `frontend/src/router.ts`, `frontend/src/routerGuard.ts`, `frontend/src/components/TopBar.vue`, `README.md`, `deploy/docker-compose.yml`
- Test: `tests/Toper.AgentTeamOffice.Tests/ViewerTests.cs`, `OfficeOptionsTests.cs`, `frontend/tests/auth.test.ts`

**Interfaces:**
- Consumes: `AuthEndpoints.SignInAsync`, `ValidateActiveAsync`, `SecurityStampClaim`, polityka `RateLimits.Login`.
- Produces:
  - `OfficeOptions.ViewerLogin : string?`, `OfficeOptions.ViewerPassword : string?` (z `ATO_VIEWER_LOGIN`/`ATO_VIEWER_PASSWORD` przez `Blank`), `bool ViewerEnabled => ViewerLogin is not null && ViewerPassword is not null`; tylko jedna ustawiona → ostrzeżenie w logu.
  - `public static class ViewerAccount { public const string Role = "viewer"; public const string DisplayName = "Podgląd"; public static string Stamp(OfficeOptions o); public static bool Matches(OfficeOptions o, string login, string password); public static Task SignInAsync(HttpContext http, OfficeOptions o); }` – `Stamp` = hex SHA-256 z `login + "\n" + password`; `Matches` – login bez rozróżniania wielkości liter, hasło przez `FixedTimeEquals` na SHA-256; ciasteczko: `ClaimTypes.Name`, `ClaimTypes.Role = viewer`, `SecurityStampClaim = Stamp`, **bez** `NameIdentifier`.
  - `AuthEndpoints.UserPolicy = "user"` (`RequireClaim(ClaimTypes.NameIdentifier)`), nakładana na grupę `/api/profile` i `GET /hooks/{file}`.
  - `/api/auth/me` dla viewera: `{ id: 0, login, displayName: "Podgląd", color: "#8A8F98", desk: null, isAdmin: false, isPluginAccount: false, isViewer: true }`; dla pozostałych `isViewer: false`.
  - Frontend: `Me.isViewer: boolean`; `RouteMeta.noViewer?: boolean` na `/profile` i `/admin`.

- [ ] **Step 1: Napisz testy** w `ViewerTests.cs` (aplikacja z losowymi `ATO_VIEWER_LOGIN`/`ATO_VIEWER_PASSWORD`, hasło 4 znaki – brak minimum):
  - `Viewer_logs_in_and_sees_office` – login → 204, `/api/auth/me` → `isViewer: true`; połączenie z `/hubs/office` dostaje `snapshot`.
  - `Viewer_gets_403_not_500_everywhere` (Review Focus 1) – `GET/POST /api/profile/keys`, `POST /api/profile/password`, `POST /api/profile/hook-config`, `GET /hooks/ato-hook.ps1`, `GET /api/admin/users`, `PUT /api/admin/users/1` → 403.
  - `Viewer_wrong_password_returns_401_and_counts_to_login_limit` – 11. próba w minucie → 429.
  - `Viewer_disabled_when_one_value_missing` – tylko login → logowanie 401.
  - `Changing_viewer_config_invalidates_session` – ciasteczko z aplikacji A przeniesione do aplikacji z tym samym `ATO_DATA_DIR` i innym hasłem viewera → `/api/auth/me` 401 (alternatywnie: podmiana `OfficeOptions` w teście przez nowy `TestApp` na tym samym katalogu danych, bo klucze ciasteczek są w `dp-keys/`).
  - `Viewer_login_does_not_shadow_db_user_with_other_login` – zwykły użytkownik loguje się jak dawniej.
  - `OfficeOptionsTests.Viewer_requires_both_values`.
  - `frontend/tests/auth.test.ts`: `guard_redirects_viewer_from_profile_and_admin_to_office`.
- [ ] **Step 2: Uruchom** `dotnet test ... --filter "FullyQualifiedName~ViewerTests|FullyQualifiedName~OfficeOptionsTests"` i `npm --prefix frontend test -- auth` → FAIL.
- [ ] **Step 3: Opcje i `ViewerAccount`.**
- [ ] **Step 4: Logowanie i walidacja ciasteczka.** `/api/auth/login`: gdy `ViewerEnabled` i login równy `ViewerLogin` (OrdinalIgnoreCase) → tylko ścieżka viewera (`Matches` → `ViewerAccount.SignInAsync` → 204, inaczej 401); w przeciwnym razie dotychczasowa ścieżka. `ValidateActiveAsync`: principal w roli `viewer` → ważny wyłącznie gdy `ViewerEnabled` i claim stempla równa się `Stamp(options)`; bez zapytania do bazy. `/me` obsługuje viewera przed `int.Parse`.
- [ ] **Step 5: `UserPolicy`** na `/api/profile` i `/hooks/{file}` (admin już ma rolę `admin` → 403).
- [ ] **Step 6: Frontend.** `routerGuard`: `to.meta.noViewer && auth.me.isViewer` → `'/'`. `TopBar.vue`: dla viewera tylko „Biuro”, przełącznik motywu, „Wyloguj”; zamiast imienia napis „Podgląd”.
- [ ] **Step 7: Dokumentacja.** README: wiersze `ATO_VIEWER_LOGIN`, `ATO_VIEWER_PASSWORD` (wspólne konto tylko do podglądu; obie puste = brak; wartości tylko w sekretach wdrożenia; zmiana wylogowuje viewerów; login nie może być loginem istniejącego konta – zasłoniłby je). Compose: obie zmienne z `:-`.
- [ ] **Step 8: Uruchom** testy z kroku 2, cały `dotnet test`, `npm --prefix frontend test && npm --prefix frontend run typecheck` → PASS.
- [ ] **Step 9: Commit** `feat: konto tylko do podglądu`, push, PR, review Copilota.

---

### Task 4: Tryb pluginu w skryptach hooków i skrypt synchronizacji

**Files:**
- Modify: `hooks/ato-hook.ps1`, `hooks/ato-hook.sh`, `tests/Toper.AgentTeamOffice.Tests/HookScriptRunner.cs`, `README.md`
- Create: `tools/Sync-PluginHooks.ps1`, `tests/Toper.AgentTeamOffice.Tests/HookPluginModeTests.cs`, `tests/Toper.AgentTeamOffice.Tests/SyncPluginHooksTests.cs`

**Interfaces:**
- Consumes: `POST /api/v1/enroll` (201 `{key, displayName, desk}`, 403 `bad_code`/`blocked`, 409 `name_taken`, 404, 400, 429), `POST /api/v1/events` (401 = klucz nieważny), `POST /api/v1/login-link` (`{url}`), `PUT /api/v1/me/name` (200/403/409) – Tasks 1–2.
- Produces (kontrakt skryptów, używany przez Task 5):
  - Wywołanie: `ato-hook.ps1|sh [tryb]`; brak trybu = zdarzenie (jak dziś), `enroll` = rejestracja przy SessionStart, `open` = `/biuro:otworz`, `name <imię>` = `/biuro:imie`.
  - Tryb pluginu ⇔ niepusta `CLAUDE_PLUGIN_DATA`. W trybie pluginu: `ATO_URL` lub `ATO_KEY` ustawione → wyjście 0 bez sieci i bez wyjścia (każdy tryb oprócz `open`/`name`, które wtedy wypisują „Biuro działa przez ręczną konfigurację hooków – użyj strony biura.”).
  - Konfiguracja: plik z `ATO_PLUGIN_CONFIG`, a gdy pusta – `<katalog skryptu>/../config.json`; JSON `{ "url": "https://...", "enrollCode": "..." }`; brak/nieczytelny → wyjście 0 bez wyjścia.
  - Pliki w `CLAUDE_PLUGIN_DATA`: `klucz` (sam klucz, jedna linia), `imie` (zarejestrowane imię, UTF-8 bez BOM). Unix: tworzone z `umask 077`; Windows: dziedziczone ACL profilu.
  - Env: `CLAUDE_PLUGIN_OPTION_DISPLAY_NAME` (imię do pierwszej rejestracji), `CLAUDE_PLUGIN_OPTION_SEND_TITLE` (`false`/`0` → bez tytułu, obok dotychczasowego `ATO_SEND_TITLE=0`), `ATO_OPEN_WITH` (tylko testy: program zamiast domyślnej przeglądarki, dostaje URL jako jedyny argument).
  - Wyjście `enroll`: najwyżej jedna linia JSON `{"systemMessage":"..."}`; `open`/`name`: jedna linia zwykłego tekstu; zdarzenia: nic.
  - Komunikaty (dokładnie): sukces `Zarejestrowano w biurze jako <imię>`; 403 `bad_code` → `Biuro: zły kod zespołu – zaktualizuj plugin`; 403 `blocked` → `Biuro: konto zablokowane – skontaktuj się z administratorem`; 409 → `Biuro: imię <imię> jest zajęte przez konto z hasłem – zmień je w /plugin`; 404 → `Biuro: rejestracja jest wyłączona na serwerze`; 400 → `Biuro: nieprawidłowe imię – zmień je w /plugin`; brak imienia → `Biuro: ustaw imię w /plugin → biuro → Configure options`; inny kod HTTP → `Biuro: rejestracja nie powiodła się (HTTP <kod>), spróbuję przy następnej sesji`; błąd sieci/timeout → brak komunikatu. `open`: `Otworzyłem biuro w przeglądarce` / bez klucza `Brak rejestracji w biurze – zacznij nową sesję Claude Code` / błąd `Nie udało się otworzyć biura – spróbuj ponownie`. `name`: `Zmieniono imię w biurze na <imię>` (+ gdy aktualizacja `display_name` się nie udała, druga linia `Zmień też imię w /plugin → biuro → Configure options.`), 409 `To imię jest zajęte – wybierz inne`, 403 `Zmiana imienia działa tylko dla kont z pluginu`, bez argumentu `Podaj nowe imię: /biuro:imie <nowe imię>`.
  - `HookScriptRunner.RunAsync(string script, string stdin, IDictionary<string,string>? env = null, string? workingDirectory = null, string? prependPath = null, IReadOnlyList<string>? args = null)`; usuwa z dziedziczonego środowiska także `CLAUDE_PLUGIN_DATA`, `CLAUDE_PLUGIN_ROOT`, `CLAUDE_PLUGIN_OPTION_DISPLAY_NAME`, `CLAUDE_PLUGIN_OPTION_SEND_TITLE`, `ATO_PLUGIN_CONFIG`, `ATO_OPEN_WITH`.
  - `tools/Sync-PluginHooks.ps1 -PluginRepo <ścieżka>`: wymaga `<ścieżka>/plugins`, tworzy `plugins/biuro/scripts`, kopiuje `hooks/ato-hook.ps1` i `hooks/ato-hook.sh` bajt w bajt (sprawdza SHA-256), na końcu wypisuje przypomnienie o podbiciu `version` w `plugins/biuro/.claude-plugin/plugin.json`; brak `plugins` → kod 1 i komunikat.

- [ ] **Step 1: Napisz testy** w `HookPluginModeTests.cs` (każdy `[Theory]` z `HookScriptData(Ps1)` i `HookScriptData(Sh)` jak w `HookScriptTests`; serwer: `TestApp` z `ATO_ENROLL_CODE` na Kestrelu jak w `Sends_event_to_server`; katalog danych i `config.json` w katalogu tymczasowym):
  - `Enroll_on_SessionStart_writes_key_and_prints_systemMessage` – `args: ["enroll"]`, `CLAUDE_PLUGIN_OPTION_DISPLAY_NAME = "Zażółć Gęśl"` → kod 0, stdout to jedna linia JSON z `systemMessage == "Zarejestrowano w biurze jako Zażółć Gęśl"` (Review Focus 5), `klucz` zaczyna się od `ato_`, `imie == "Zażółć Gęśl"`, konto z pluginu w bazie.
  - `Enroll_with_existing_key_does_nothing` – plik `klucz` istnieje, `url` na zamknięty port → stdout pusty, czas < 1 s.
  - `Event_mode_sends_with_key_from_plugin_data` – po rejestracji `PreToolUse` bez trybu → sesja w `OfficeState`, stdout pusty.
  - `Event_without_key_file_sends_nothing` (Review Focus 4) – listener TCP nie dostaje połączenia.
  - `Event_401_deletes_key_file` – klucz unieważniony przez `ApiKeyService.RevokeAsync` → po zdarzeniu brak pliku `klucz`, `imie` zostaje. Skrypt usuwa plik tylko, gdy nadal zawiera ten sam klucz.
  - `Reenroll_uses_stored_name_not_option` – `imie = "Nowe"`, opcja `"Stare"`, brak klucza → konto „Nowe”.
  - `Manual_config_wins_in_plugin_mode` – `ATO_URL`/`ATO_KEY` ustawione + `CLAUDE_PLUGIN_DATA` → dla `enroll` i zdarzenia: brak połączeń z listenerem, stdout pusty.
  - `Enroll_bad_code_prints_reason_and_writes_no_key` i `Enroll_blocked_prints_reason` – teksty z kontraktu.
  - `Enroll_exits_0_within_5s_when_server_hangs` (Review Focus 4) – listener przyjmuje połączenie i milczy → kod 0, stdout pusty, `Elapsed < 5 s`.
  - `Plugin_send_title_false_leaves_out_title` – `ATO_DRY_RUN=1`, `CLAUDE_PLUGIN_DATA` ustawione, `CLAUDE_PLUGIN_OPTION_SEND_TITLE=false`, fixture `prompt-with-title` → brak `title`.
  - `Name_command_renames_and_stores_name` – `args: ["name", "Nowe Imię"]` → stdout zaczyna się od `Zmieniono imię w biurze na Nowe Imię`, `imie` zaktualizowane, `DisplayName` w bazie; drugi przypadek: imię konta z hasłem → `To imię jest zajęte – wybierz inne`, `imie` bez zmian. (`claude` nieobecne na PATH testu → druga linia z podpowiedzią.)
  - `Open_command_opens_link_and_never_prints_it` – `ATO_OPEN_WITH` = fałszywy otwieracz (Windows `.cmd`, Unix skrypt sh) zapisujący argument do pliku → stdout dokładnie `Otworzyłem biuro w przeglądarce`, nie zawiera `#` ani `login/link`; zapisany URL pasuje do `^http://127\.0\.0\.1:\d+/login/link#[A-Za-z0-9_-]{43}$`.
  - `Open_command_without_key_prints_hint`.
  - `Ps1_is_pure_ascii` (Review Focus 5) – wszystkie bajty `hooks/ato-hook.ps1` < 0x80 (`[Fact]`).
  - `Sh_is_noop_on_windows_in_plugin_mode` – tylko Windows (`Sh` przez Git Bash), `CLAUDE_PLUGIN_DATA` ustawione, `enroll` i zdarzenie → brak połączeń, stdout pusty.
  - Istniejące `HookScriptTests` bez zmian (tryb bez `CLAUDE_PLUGIN_DATA`).
  - `SyncPluginHooksTests.cs` (tylko Windows, `powershell.exe`): `Copies_scripts_byte_identical_and_reminds_about_version` (katalog tymczasowy z `plugins/` → pliki identyczne, stdout zawiera `version`); `Fails_without_plugins_dir` (kod 1).
- [ ] **Step 2: Uruchom** `dotnet test ... --filter "FullyQualifiedName~HookPluginModeTests|FullyQualifiedName~SyncPluginHooksTests"` → FAIL.
- [ ] **Step 3: `HookScriptRunner`** – parametr `args`, czyszczenie zmiennych pluginu.
- [ ] **Step 4: `ato-hook.ps1`.** Na początku rozbiór trybu z `$args`; ścieżka bez `CLAUDE_PLUGIN_DATA` nietknięta. Wspólny budżet `$Clock` (4,5 s) dla rejestracji i zdarzenia; żądania HTTP przez ten sam `HttpClient` bez przekierowań, timeout 3 s, z kontrolą `secure_target` jak dziś; odczyt statusu i treści odpowiedzi (`error`) tylko gdy zadanie zakończyło się w budżecie. Nazwa maszyny `$env:COMPUTERNAME` (max 40). `open`: `Start-Process $url` (lub `ATO_OPEN_WITH`). `name`: po 200 zapis `imie`, potem best-effort `claude plugin configure biuro --values-stdin` z `{"display_name": "<imię>"}` na stdin i limitem 3 s; porażka/brak `claude` → druga linia podpowiedzi. Komunikaty z polskimi znakami budowane z `[char]`; JSON przez `ConvertTo-Json -Compress`; wypis przez `[Console]::OpenStandardOutput()` w UTF-8 jak w dry-run. Nagłówek pliku: opis trybu pluginu, plików i zmiennych.
- [ ] **Step 5: `ato-hook.sh`.** To samo zachowanie; na początku `main`: tryb pluginu i `OS=Windows_NT` → `return 0` (na Windows działa wariant ps1). Status przez `curl -w '%{http_code}' -o <plik tymczasowy>`, klucz dalej przez `--config -`; parsowanie odpowiedzi i budowa JSON przez jq/python3 jak dziś; nazwa maszyny `uname -n` skrócona do pierwszej kropki i 40 znaków; `open` przez `ATO_OPEN_WITH`, potem `open` (macOS) albo `xdg-open`, wyjście otwieracza do `/dev/null`.
- [ ] **Step 6: `tools/Sync-PluginHooks.ps1`.**
- [ ] **Step 7: README.** Sekcja „Instalacja przez plugin `biuro`” w „Instrukcji dla członka zespołu” (ogólnie, bez nazw i adresów): instalacja pluginu z firmowego katalogu, imię przy instalacji, rejestracja przy pierwszej sesji i komunikat, `/biuro:otworz`, `/biuro:imie`, wyłączenie tytułu przez opcję pluginu, pierwszeństwo konfiguracji ręcznej (nie trzeba usuwać, ale zdarzenia idą ręczną ścieżką), odinstalowanie usuwa klucz lokalnie (konto zostaje – admin może je zablokować). Akapit dla utrzymującego: `tools/Sync-PluginHooks.ps1` po każdej zmianie `hooks/`.
- [ ] **Step 8: Uruchom** `dotnet test` (cały, z `HookScriptTests`) → PASS na Windows z Git Bash; zanotuj w PR, które warianty zostały pominięte z braku interpretera.
- [ ] **Step 9: Commit** `feat: tryb pluginu w skryptach hooków i synchronizacja z repozytorium pluginów`, push, PR, review Copilota.

---

### Task 5: Plugin `biuro` w firmowym repozytorium pluginów

Praca w `<KLON_PLUGINOW>` (ścieżka i wartości `config.json` od kontrolera). Wymaga zmergowanych Tasks 1–4.

**Files (w `<KLON_PLUGINOW>`):**
- Create: `plugins/biuro/.claude-plugin/plugin.json`, `plugins/biuro/hooks/hooks.json`, `plugins/biuro/config.json`, `plugins/biuro/commands/otworz.md`, `plugins/biuro/commands/imie.md`, `plugins/biuro/scripts/ato-hook.ps1`, `plugins/biuro/scripts/ato-hook.sh` (z `Sync-PluginHooks.ps1`)
- Modify: `.claude-plugin/marketplace.json`, `README.md`
- Test: `plugins/biuro/scripts/Test-BiuroPlugin.ps1` (albo ścieżka wynikająca z wzorca wyszukiwania w `tests/Invoke-AllTests.ps1`)

**Interfaces:**
- Consumes: kontrakt skryptów z Task 4 (tryby, `config.json`, `CLAUDE_PLUGIN_DATA`, `CLAUDE_PLUGIN_OPTION_*`, `ATO_PLUGIN_CONFIG`, `ATO_OPEN_WITH`).
- Produces:
  - `plugin.json`: `name: "biuro"`, `version: "1.0.0"`, `description` po polsku, `userConfig`: `display_name` (`type: "string"`, `title: "Imię widoczne w biurze"`, `required: true`, bez `default`), `send_title` (`type: "boolean"`, `title: "Wysyłaj tytuł sesji"`, `default: true`).
  - `config.json`: `{ "url": "<ATO_PUBLIC_URL>", "enrollCode": "<KOD_ZESPOLU>" }` – wartości od kontrolera.
  - `hooks.json`: dla każdego z 11 zdarzeń (SessionStart, SessionEnd, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure, SubagentStart, SubagentStop, Stop, Notification, PermissionRequest; `matcher: "*"` dla PreToolUse, PostToolUse, PostToolUseFailure, Notification, PermissionRequest) jeden wpis z dwoma hookami `async: true`, `timeout: 10`, `onFailure: "continue"`: exec `powershell.exe` z `args: ["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File","${CLAUDE_PLUGIN_ROOT}/scripts/ato-hook.ps1"]` oraz exec `bash` z `args: ["${CLAUDE_PLUGIN_ROOT}/scripts/ato-hook.sh"]`. SessionStart ma dodatkowy wpis synchroniczny (bez `async`) z tymi samymi dwoma hookami i argumentem `enroll` (żeby `systemMessage` dotarł do użytkownika; przy istniejącym kluczu kończy się bez sieci). Na Windows wariant sh kończy się od razu (Task 4), na Unix nie ma `powershell.exe`.
  - Polecenia: `commands/otworz.md` (`description: Otwórz biuro w przeglądarce (jednorazowy link)`), `commands/imie.md` (`description: Zmień imię widoczne w biurze`, `argument-hint: <nowe imię>`); oba z `allowed-tools: Bash(powershell.exe:*), Bash(bash:*)` i krótką instrukcją dla modelu: uruchom dokładnie jedno polecenie zależnie od systemu (`powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${CLAUDE_PLUGIN_ROOT}/scripts/ato-hook.ps1" open` lub `bash "${CLAUDE_PLUGIN_ROOT}/scripts/ato-hook.sh" open`; dla `imie` tryb `name` z `$ARGUMENTS` w cudzysłowie), przekaż użytkownikowi wyłącznie wypisaną linię, niczego nie dopowiadaj.

- [ ] **Step 1: Poznaj konwencje** – przeczytaj README, `.claude-plugin/marketplace.json`, `plugin.json` istniejącego pluginu (siostrzany, tylko skille) i `tests/Invoke-AllTests.ps1` (wzorzec wyszukiwania `Test-*.ps1`, sposób raportowania błędu). Ustal miejsce pliku testu. Załóż gałąź od `main`.
- [ ] **Step 2: Skopiuj skrypty** – z repozytorium aplikacji: `powershell.exe -File J:/AI/ClaudeCodeVisualTown/tools/Sync-PluginHooks.ps1 -PluginRepo <KLON_PLUGINOW>`; oczekiwane: dwa pliki w `plugins/biuro/scripts/` i przypomnienie o wersji.
- [ ] **Step 3: Napisz test** `Test-BiuroPlugin.ps1` (pwsh, `$ErrorActionPreference='Stop'`, `exit 1` przy pierwszym błędzie z czytelnym komunikatem):
  - `plugin.json` parsuje się, `name == "biuro"`, `version` w formacie `X.Y.Z`, `display_name` wymagane, typ string, bez `default`; `send_title` boolean z `default: true`.
  - `marketplace.json` ma wpis `biuro` ze `source == "./plugins/biuro"`.
  - `hooks.json`: dokładnie 11 zdarzeń z listy; każdy hook używa `${CLAUDE_PLUGIN_ROOT}`; każdy wpis ma wariant `powershell.exe` i `bash`; SessionStart ma wpis synchroniczny z `enroll`; matcher `*` dokładnie dla 5 zdarzeń.
  - `config.json`: `url` zaczyna się od `https://`, `enrollCode` niepusty i różny od placeholdera `<KOD_ZESPOLU>`.
  - `scripts/ato-hook.ps1` czysto ASCII.
  - Test działania (Review Focus 5): lokalny `System.Net.HttpListener` na `http://127.0.0.1:<wolny port>/` udaje serwer (`/api/v1/enroll` → 201 `{"key":"ato_abcdefgh_x","displayName":"Zażółć","desk":1}`); skrypt uruchomiony przez `powershell.exe` (gdy jest; inaczej `pwsh`) z `enroll`, tymczasowym `CLAUDE_PLUGIN_DATA`, `ATO_PLUGIN_CONFIG` → tymczasowy config z adresem listenera, `CLAUDE_PLUGIN_OPTION_DISPLAY_NAME="Zażółć"` → kod 0, stdout JSON z `systemMessage == "Zarejestrowano w biurze jako Zażółć"`, plik `klucz` zawiera klucz. Na Unix ten sam test dla `bash ato-hook.sh`.
- [ ] **Step 4: Uruchom** `pwsh -File tests/Invoke-AllTests.ps1` → FAIL (brak plików pluginu).
- [ ] **Step 5: Utwórz** `plugin.json`, `hooks.json`, `config.json` (wartości od kontrolera), oba polecenia, wpis w `marketplace.json`, sekcję README (instalacja z `<marketplace>`, imię, rejestracja i komunikat, `/biuro:otworz`, `/biuro:imie`, co jest wysyłane – allowlista, wyłączenie tytułu opcją `send_title`, pierwszeństwo konfiguracji ręcznej, odinstalowanie, ryzyko wspólnego imienia).
- [ ] **Step 6: Uruchom** `pwsh -File tests/Invoke-AllTests.ps1` → wszystkie testy PASS, kod 0.
- [ ] **Step 7: Weryfikacja na żywo** przeciw lokalnemu serwerowi (`dotnet run --project src/Toper.AgentTeamOffice.Web` w Development z `ATO_ENROLL_CODE` wygenerowanym lokalnie) albo wdrożonemu, jeśli kontroler już je zaktualizował. Dla lokalnego: `ATO_PLUGIN_CONFIG` w powłoce uruchamiającej wskazuje tymczasowy config z `http://localhost:<port>`. Uruchom `claude --plugin-dir ./plugins/biuro`; imię przez dialog, a gdy `--plugin-dir` go nie pokazuje – przez `/plugin` → Configure options (zanotuj, co zadziałało). Sprawdź i zapisz w PR: (a) pierwsza sesja pokazuje „Zarejestrowano w biurze jako …”, druga nic; (b) postać przy biurku w przeglądarce; (c) `/biuro:otworz` otwiera zalogowane biuro, w transkrypcie brak linku; (d) `/biuro:imie Test2` zmienia imię na scenie i informuje o `display_name`; (e) brak komunikatów „hook error” w transkrypcie na Windows; (f) zatrzymany serwer → sesja startuje bez opóźnienia odczuwalnego > 5 s i bez komunikatów. Jeśli `${CLAUDE_PLUGIN_ROOT}` nie jest podstawiany w treści poleceń albo `claude plugin configure` ma inną składnię, poprawka trafia do `hooks/` w repozytorium aplikacji (osobny PR), potem ponowny `Sync-PluginHooks.ps1` i podbicie `version`.
- [ ] **Step 8: Commit** w `<KLON_PLUGINOW>` `feat: plugin biuro – obecność agentów w biurze z samorejestracją`. **Bramka:** zapytaj użytkownika w czacie o zgodę na push i PR do `main` firmowego repozytorium pluginów; dopiero po wyraźnym „tak” push i PR. W opisie PR żadnych sekretów (kod jest w `config.json`, w opisie go nie powtarzać).

---

## Uwaga końcowa: wdrożenie (praca kontrolera, nie zadanie)

Po zmergowaniu Tasks 1–3 i przed PR-em z Task 5: wygenerować losowy `ATO_ENROLL_CODE` (np. 32 bajty base64url), ustawić go oraz `ATO_VIEWER_LOGIN` / `ATO_VIEWER_PASSWORD` w sekretach stacku, przebudować i wdrożyć; sprawdzić `POST /api/v1/enroll` z błędnym kodem (403) i logowanie viewera. Ten sam kod trafia wyłącznie do `config.json` w firmowym repozytorium pluginów. Kolejność: najpierw serwer, potem PR z pluginem. Każda późniejsza zmiana `hooks/` = `tools/Sync-PluginHooks.ps1` + podbicie `version` pluginu.
