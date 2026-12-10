# Toper.AgentTeamOffice – plan implementacji

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Cel:** wspólne, webowe, izometryczne biuro na żywo, w którym zespół (~10 osób) widzi, kto pracuje, nad czym (folder · gałąź · tytuł sesji) i co robią jego agenci i subagenci Claude Code. Dane płyną z hooków Claude Code.

**Architektura:** jedna aplikacja ASP.NET Core w jednym kontenerze. Przyjmuje zdarzenia z hooków (`POST /api/v1/events`, klucz Bearer), trzyma stan biura w pamięci, rozsyła snapshot i delty przez SignalR, serwuje zbudowany frontend Vue 3 + Three.js z `wwwroot`. Konta, hashe kluczy i biurka są w SQLite. Po stronie klienta działa asynchroniczny skrypt hooka (PowerShell/bash), który wysyła wyłącznie pola z allowlisty.

**Tech stack:** .NET 10 (ASP.NET Core Minimal API, SignalR, EF Core SQLite, built-in RateLimiter), xUnit + `Microsoft.AspNetCore.Mvc.Testing`; Vue 3 + Vite + TypeScript, Pinia, vue-router, `@microsoft/signalr`, three (+ `GLTFLoader`, `CSS2DRenderer`), Vitest; Docker, Portainer stack, nginx.

**Spec:** [docs/superpowers/specs/2026-12-10-agent-team-office-design.md](../specs/2026-12-10-agent-team-office-design.md). Wzór stylu: [assets/2026-12-10-szkice-stylu-biura.html](../specs/assets/2026-12-10-szkice-stylu-biura.html), karta B.

## Global Constraints

- Prompt, `tool_input`, `tool_response`, pełna ścieżka, komenda shella ani treść kodu **nigdy** nie opuszczają komputera użytkownika. Skrypt hooka buduje payload z **allowlisty**, nie z blocklisty.
- Wysyłane pola (camelCase): `protocol` (=1), `event`, `sessionId`, `agentId?`, `agentType?`, `tool?`, `notificationType?`, `folder?` (= `basename(cwd)`), `branch?`, `title?` (= `session_title`, nigdy fragment promptu), `ts` (ISO 8601 UTC), `client`.
- Hook: `type: "command"`, `"async": true`, zawsze kod wyjścia 0, nic na stdout/stderr (poza trybem `ATO_DRY_RUN=1`), timeout żądania 3 s, twardy limit życia procesu 5 s, bez kolejki i ponawiania.
- Hook nie zmienia decyzji o uprawnieniach (`PermissionRequest` czysto obserwacyjny).
- Klucz API: losowe 32 bajty, format `ato_<prefiks8>_<sekret>`, w bazie wyłącznie SHA-256, pokazywany raz. Hasła przez `PasswordHasher<User>`.
- Wszystko poza `POST /api/auth/login`, `POST /api/v1/events` (z kluczem), `GET /healthz` i statycznymi plikami SPA wymaga zalogowania. Hub `/hubs/office` tylko dla zalogowanych.
- Tekst z hooków przycinany do 120 znaków, bez znaków sterujących, renderowany wyłącznie jako tekst (zakaz `v-html` i `innerHTML` dla tych danych).
- Stany (wartości na drucie): `computer`, `library`, `thinking`, `waiting`, `idle`.
- Wygasanie (domyślne, konfigurowalne): aktywny → `idle` po 10 min, `idle` → sesja znika po 30 min, subagent znika po 10 min ciszy.
- Biurka: `ATO_DESK_COUNT` domyślnie 12, jedno biurko = jeden użytkownik.
- Przy biurku max 5 subagentów, reszta jako `+N`.
- Jeden obraz Docker, port 8080, wolumen `/data`, TLS na zewnętrznym nginx (Portainer), WebSocket dla `/hubs/`.
- Język UI: polski. Atrybucja Kenney (CC0) w stopce.
- Pobieranie paczek z modelami (Kenney) wymaga zgody użytkownika w czacie przed pobraniem.

## Review Focus

1. **Payload hooka z nieznanymi lub nowymi polami** (np. `tool_response`, `prompt` w innym zdarzeniu, przyszłe pola z treścią): nic spoza allowlisty nie trafia do wyjścia. Test: fixture `unknown-fields.json` w Task 8.
2. **Polskie znaki, spacje i ścieżki Windows** w `cwd`/gałęzi/tytule (`C:\Projekty\Zażółć gęślą\api\`, ukośnik na końcu): `folder` = `api`, znaki nienaruszone po drodze hook → serwer → ekran. Testy w Task 8 (hook) i Task 5 (sanitizer).
3. **Zdarzenia w złej kolejności lub bez poprzedników** (narzędzie przed `SessionStart`, zdarzenie subagenta po `Stop`, zdarzenie po wygaśnięciu sesji): sesja/subagent tworzeni leniwie, bez wyjątku, bez duplikatów. Testy w Task 4.
4. **Serwer wyłączony albo zawieszony** (połączenie przyjęte, brak odpowiedzi): hook kończy się w ≤ 5 s z kodem 0 i pustym wyjściem. Test w Task 8.
5. **Dezaktywacja użytkownika lub unieważnienie klucza w trakcie sesji:** kolejne zdarzenia dostają 401. Dezaktywacja natychmiast usuwa sesje użytkownika z biura u wszystkich oglądających. Testy w Task 7.

---

## Struktura plików

```
Toper.AgentTeamOffice.slnx
.gitignore  .dockerignore  README.md
hooks/
  ato-hook.ps1                 # skrypt hooka Windows (PS 5.1+)
  ato-hook.sh                  # skrypt hooka macOS/Linux (bash + curl)
src/Toper.AgentTeamOffice.Web/
  Program.cs                  # składanie aplikacji, middleware, mapowanie endpointów
  OfficeOptions.cs        # opcje z env ATO_*
  Data/AppDbContext.cs  Data/User.cs  Data/ApiKey.cs  Data/AdminSeeder.cs  Data/Migrations/
  Auth/AuthEndpoints.cs       # login/logout/me
  Auth/ApiKeyService.cs       # generowanie, hash, rozwiązywanie klucza
  Auth/RateLimits.cs          # polityki RateLimiter
  Profile/ProfileEndpoints.cs # moje klucze, hasło, konfiguracja hooka
  Profile/HookConfigBuilder.cs
  Admin/AdminEndpoints.cs
  Ingest/HookEventDto.cs  Ingest/EventSanitizer.cs  Ingest/IngestEndpoints.cs
  Office/OfficeModels.cs      # ActorState, widoki, delty, snapshot
  Office/ToolClassifier.cs
  Office/OfficeState.cs       # silnik stanu (czysty, bez I/O)
  Office/OfficeHub.cs  Office/OfficeBroadcaster.cs  Office/ExpiryService.cs
  Office/UserDirectory.cs     # cache użytkowników (imię, kolor, biurko) dla snapshotu
tests/Toper.AgentTeamOffice.Tests/
  TestApp.cs                  # WebApplicationFactory z SQLite in-memory
  *Tests.cs
  HookFixtures/*.json
frontend/
  package.json  vite.config.ts  tsconfig.json  index.html
  src/main.ts  src/App.vue  src/router.ts
  src/api/http.ts  src/api/types.ts  src/api/officeHub.ts
  src/stores/auth.ts  src/stores/office.ts
  src/office/deskModel.ts     # wybór głównej sesji, pomocników, subagentów, +N
  src/scene/OfficeScene.ts  src/scene/layout.ts  src/scene/assets.ts
  src/scene/Character.ts  src/scene/animations.ts  src/scene/labels.ts
  src/views/LoginView.vue  OfficeView.vue  ProfileView.vue  AdminView.vue
  src/components/TopBar.vue
  public/models/              # GLB z paczek Kenney + LICENSE
  tests/*.test.ts
deploy/
  Dockerfile  docker-compose.yml  nginx/agent-team-office.conf
```

Frontend buduje się (`npm run build`) do `src/Toper.AgentTeamOffice.Web/wwwroot` (Vite `build.outDir`). Skrypty z `hooks/` są dołączone do aplikacji jako `Content` (link w csproj) i serwowane z autoryzacją.

---

### Task 1: Repozytorium, solucja i szkielet aplikacji

**Files:**
- Create: `.gitignore` (dopisz do istniejącego: `bin/ obj/ node_modules/ src/Toper.AgentTeamOffice.Web/wwwroot/ *.db .superpowers/`), `.dockerignore`, `Toper.AgentTeamOffice.slnx`, `src/Toper.AgentTeamOffice.Web/Toper.AgentTeamOffice.Web.csproj`, `src/Toper.AgentTeamOffice.Web/Program.cs`, `src/Toper.AgentTeamOffice.Web/OfficeOptions.cs`, `tests/Toper.AgentTeamOffice.Tests/Toper.AgentTeamOffice.Tests.csproj`, `tests/Toper.AgentTeamOffice.Tests/TestApp.cs`
- Test: `tests/Toper.AgentTeamOffice.Tests/HealthTests.cs`

**Interfaces:**
- Produces:
  - `public partial class Program` (dla `WebApplicationFactory<Program>`)
  - `record OfficeOptions { string PublicUrl; int DeskCount = 12; int ActiveTimeoutMinutes = 10; int IdleTimeoutMinutes = 30; int SubagentTimeoutMinutes = 10; string? AdminLogin; string? AdminPassword; string[] KnownProxies = []; int IngestPerKeyPerSecond = 20; string DataDir = "/data"; }` z `static OfficeOptions FromConfiguration(IConfiguration c)`, który czyta klucze `ATO_PUBLIC_URL`, `ATO_DESK_COUNT`, `ATO_ACTIVE_TIMEOUT_MINUTES`, `ATO_IDLE_TIMEOUT_MINUTES`, `ATO_SUBAGENT_TIMEOUT_MINUTES`, `ATO_ADMIN_LOGIN`, `ATO_ADMIN_PASSWORD`, `ATO_KNOWN_PROXIES` (lista po przecinku), `ATO_INGEST_PER_KEY_PER_SECOND`, `ATO_DATA_DIR`.
  - `TestApp : WebApplicationFactory<Program>` ustawia `ATO_DATA_DIR` na katalog tymczasowy i pozwala nadpisać opcje oraz `TimeProvider` (`FakeTimeProvider` z `Microsoft.Extensions.TimeProvider.Testing`).

- [ ] **Step 1:** `git init`, utwórz solucję `dotnet new slnx -n Toper.AgentTeamOffice`, projekt `dotnet new web -o src/Toper.AgentTeamOffice.Web -f net10.0`, `dotnet new xunit -o tests/Toper.AgentTeamOffice.Tests -f net10.0`, referencje, pakiety testowe (`Microsoft.AspNetCore.Mvc.Testing`, `Microsoft.Extensions.TimeProvider.Testing`).
- [ ] **Step 2: Napisz test** `HealthTests.Healthz_returns_200`: `GET /healthz` → `200`.
- [ ] **Step 3:** `dotnet test` → FAIL (404).
- [ ] **Step 4:** W `Program.cs` dodaj `MapHealthChecks("/healthz")`, rejestrację `OfficeOptions` jako singletonu i `TimeProvider.System`.
- [ ] **Step 5:** `dotnet test` → PASS.
- [ ] **Step 6: Commit** `chore: szkielet solucji Toper.AgentTeamOffice`.

---

### Task 2: Baza, konta i logowanie

**Files:**
- Create: `Data/AppDbContext.cs`, `Data/User.cs`, `Data/ApiKey.cs`, `Data/AdminSeeder.cs`, `Data/Migrations/*` (`dotnet ef migrations add Initial`), `Auth/AuthEndpoints.cs`, `Auth/RateLimits.cs`
- Modify: `Program.cs`
- Test: `tests/Toper.AgentTeamOffice.Tests/AuthTests.cs`

**Interfaces:**
- Produces:
  - `class User { int Id; string Login (unikalny, case-insensitive); string DisplayName; string PasswordHash; string Color ("#RRGGBB"); int? Desk (unikalny gdy nie null); bool IsAdmin; bool IsActive = true; DateTimeOffset CreatedAt; }`
  - `class ApiKey { int Id; int UserId; string Name; string Prefix (8 znaków, unikalny); string Hash (hex SHA-256 całego klucza); DateTimeOffset CreatedAt; DateTimeOffset? LastUsedAt; DateTimeOffset? RevokedAt; }`
  - `AppDbContext` z `DbSet<User> Users`, `DbSet<ApiKey> ApiKeys`. Plik `{DataDir}/agentteamoffice.db`. Migracje stosowane przy starcie.
  - `AdminSeeder.SeedAsync(AppDbContext, OfficeOptions)`: gdy brak użytkowników, a `AdminLogin`/`AdminPassword` są ustawione, tworzy admina (`IsAdmin = true`, `DisplayName = AdminLogin`, `Color = "#2C7BE5"`, `Desk = null`).
  - Cookie auth: nazwa `ato_auth`, `HttpOnly`, `SecurePolicy = Always`, `SameSite = Lax`, sliding 14 dni. Dla `/api/*` brak przekierowań: 401/403 zamiast redirect. Claimy: `NameIdentifier` = Id, `Name` = Login, rola `admin` gdy `IsAdmin`. Polityka `"admin"` = rola admin. Każde żądanie z cookie sprawdza `IsActive` (dezaktywowany → 401 i wylogowanie): walidacja w `OnValidatePrincipal`.
  - `POST /api/auth/login` body `{ "login": string, "password": string }` → `204` + cookie | `401`. `POST /api/auth/logout` → `204`. `GET /api/auth/me` → `{ id, login, displayName, color, desk, isAdmin }` | `401`.
  - `RateLimits`: polityka `"login"` (fixed window 10 prób / 1 min, partycja = IP + login), `"ingest"` (token bucket `IngestPerKeyPerSecond`/s, burst ×2, partycja = prefiks klucza), `"ingest-unauth"` (30 / min per IP, liczone dla odpowiedzi 401). Odrzucenie → `429`.

- [ ] **Step 1: Napisz testy** w `AuthTests`:
  - `Seeder_creates_admin_when_db_empty`: przy `ATO_ADMIN_LOGIN=admin`, `ATO_ADMIN_PASSWORD=Haslo123!` login zwraca 204, a `me` zwraca `isAdmin == true`.
  - `Login_wrong_password_returns_401`.
  - `Me_without_cookie_returns_401_not_redirect`.
  - `Login_is_rate_limited_after_10_attempts` → 11. próba `429`.
  - `Deactivated_user_cookie_is_rejected`: zaloguj, ustaw w DB `IsActive = false`, `me` → 401.
- [ ] **Step 2:** `dotnet test --filter AuthTests` → FAIL.
- [ ] **Step 3:** Zaimplementuj encje, kontekst, migrację, seeder, cookie auth, endpointy i polityki.
- [ ] **Step 4:** `dotnet test --filter AuthTests` → PASS.
- [ ] **Step 5: Commit** `feat: konta, logowanie cookie i limity prób`.

---

### Task 3: Klucze API i profil użytkownika

**Files:**
- Create: `Auth/ApiKeyService.cs`, `Profile/ProfileEndpoints.cs`
- Test: `tests/Toper.AgentTeamOffice.Tests/ApiKeyTests.cs`, `tests/Toper.AgentTeamOffice.Tests/ProfileTests.cs`

**Interfaces:**
- Consumes: `AppDbContext`, `ApiKey`, `User` (Task 2).
- Produces:
  - `ApiKeyService.CreateAsync(int userId, string name) -> Task<(ApiKey Entity, string Plaintext)>`: plaintext `ato_{prefix}_{secret}`, gdzie `prefix` = 8 znaków `[a-z0-9]`, `secret` = 32 losowe bajty w base64url bez paddingu.
  - `ApiKeyService.Hash(string plaintext) -> string` (hex SHA-256, małe litery).
  - `ApiKeyService.ResolveAsync(string plaintext) -> Task<ResolvedKey?>`, gdzie `record ResolvedKey(int KeyId, int UserId, string Prefix)`. Zwraca null dla złego formatu, nieznanego, unieważnionego klucza albo nieaktywnego użytkownika. Porównanie hashy w czasie stałym (`CryptographicOperations.FixedTimeEquals`). Aktualizuje `LastUsedAt` najwyżej raz na minutę na klucz. Wynik cache'owany w pamięci na 30 s, a cache jest unieważniany przez `Invalidate(int userId)`.
  - `ApiKeyService.RevokeAsync(int keyId)`, `RevokeAllForUserAsync(int userId)`.
  - `GET /api/profile/keys` → `[{ id, name, prefix, createdAt, lastUsedAt, revokedAt }]`. `POST /api/profile/keys` `{ name }` → `201 { id, name, prefix, key }` (jedyny moment, w którym `key` jest zwracany). `DELETE /api/profile/keys/{id}` → `204` (tylko własny klucz, inaczej `404`).
  - `POST /api/profile/password` `{ current, new }` → `204` | `400` (złe obecne hasło albo nowe krótsze niż 10 znaków).

- [ ] **Step 1: Napisz testy:**
  - `Created_key_resolves_to_user` i `Hash_is_stored_not_plaintext` (w DB brak plaintextu, `Hash == Hash(plaintext)`).
  - `Revoked_key_does_not_resolve`, `Key_of_inactive_user_does_not_resolve`, `Malformed_key_returns_null` (np. `"abc"`, `"ato__x"`).
  - `Profile_create_key_returns_key_once`: `GET` listy nie zawiera pola `key`.
  - `Cannot_delete_someone_elses_key` → 404.
  - `Change_password_requires_current`.
- [ ] **Step 2:** `dotnet test` → FAIL.
- [ ] **Step 3:** Zaimplementuj serwis i endpointy (grupa `/api/profile` z `RequireAuthorization()`).
- [ ] **Step 4:** `dotnet test` → PASS.
- [ ] **Step 5: Commit** `feat: klucze API i profil`.

---

### Task 4: Silnik stanu biura

Serce systemu. Czysty kod, bez I/O, z czasem przekazywanym jawnie.

**Files:**
- Create: `Office/OfficeModels.cs`, `Office/ToolClassifier.cs`, `Office/OfficeState.cs`
- Test: `tests/Toper.AgentTeamOffice.Tests/ToolClassifierTests.cs`, `tests/Toper.AgentTeamOffice.Tests/OfficeStateTests.cs`

**Interfaces:**
- Produces:
  - `enum ToolActivity { Library, Computer, Ignored }`; `ToolClassifier.Classify(string? tool) -> ToolActivity`. Biblioteczka: `Read`, `Grep`, `Glob`, `WebSearch`, `WebFetch`, `LSP`, `ToolSearch` oraz nazwy zaczynające się od `ListMcpResources` / `ReadMcpResource`. Ignorowane: `Task`, `Agent`. Wszystko inne (w tym `mcp__*` i null) to Computer. Listy przekazywane w konstruktorze (domyślne jak wyżej), żeby dało się je zmienić konfiguracją.
  - `static class ActorState { const string Computer = "computer", Library = "library", Thinking = "thinking", Waiting = "waiting", Idle = "idle"; }`
  - `record HookEvent(string Event, string SessionId, string? AgentId, string? AgentType, string? Tool, string? NotificationType, string? Folder, string? Branch, string? Title)`. To już oczyszczona wersja DTO (Task 5).
  - `record SessionView(string Key, int UserId, string SessionId, string? Folder, string? Branch, string? Title, string State, DateTimeOffset LastEventAt)`, gdzie `Key = $"{userId}:{sessionId}"`.
  - `record SubagentView(string Key, string SessionKey, int UserId, string AgentId, string? AgentType, string State, DateTimeOffset LastEventAt)`, gdzie `Key = $"{SessionKey}:{agentId}"`.
  - `abstract record OfficeDelta(string Kind)` z podtypami: `SessionUpdated(SessionView Session)` → Kind `"sessionUpdated"`, `SessionRemoved(string Key)` → `"sessionRemoved"`, `SubagentUpdated(SubagentView Subagent)` → `"subagentUpdated"`, `SubagentRemoved(string Key)` → `"subagentRemoved"`, `UserUpdated(UserView User)` → `"userUpdated"`, `UserRemoved(int UserId)` → `"userRemoved"`.
  - `record UserView(int Id, string DisplayName, string Color, int? Desk)`; `record OfficeSnapshot(int DeskCount, IReadOnlyList<UserView> Users, IReadOnlyList<SessionView> Sessions, IReadOnlyList<SubagentView> Subagents)`.
  - `class OfficeState(ToolClassifier classifier, OfficeOptions options)`, bezpieczna wątkowo (jeden `lock`):
    - `IReadOnlyList<OfficeDelta> Apply(int userId, HookEvent e, DateTimeOffset now)`
    - `IReadOnlyList<OfficeDelta> Expire(DateTimeOffset now)`
    - `IReadOnlyList<OfficeDelta> RemoveUser(int userId)` (usuwa sesje i subagentów użytkownika)
    - `(IReadOnlyList<SessionView>, IReadOnlyList<SubagentView>) Live()`

  Reguły `Apply` (cel = subagent, gdy `AgentId != null`, inaczej sesja; sesja i subagent tworzeni leniwie przy każdym zdarzeniu; puste `Folder`/`Branch`/`Title` w zdarzeniu **nie** kasują znanych wartości):

  | `Event` | Efekt |
  |---|---|
  | `SessionStart` | sesja → `idle` |
  | `UserPromptSubmit` | cel → `thinking`, aktualizacja `Folder`/`Branch`/`Title` |
  | `PreToolUse` | wg `Classify`: Library → `library`, Computer → `computer`, Ignored → bez zmiany stanu (tylko `LastEventAt`) |
  | `PostToolUse`, `PostToolUseFailure` | cel → `thinking` |
  | `PermissionRequest`; `Notification` z `permission_prompt` | cel → `waiting` |
  | `Stop`; `Notification` z `idle_prompt` | sesja → `idle`, wszyscy jej subagenci usunięci |
  | `SubagentStart` | subagent (`AgentId` wymagany, inaczej ignoruj) → `thinking` |
  | `SubagentStop` | subagent usunięty |
  | `SessionEnd` | sesja i jej subagenci usunięci |
  | inne | tylko `LastEventAt` |

  Każde zdarzenie dla subagenta odświeża też `LastEventAt` jego sesji (bez zmiany stanu sesji). Delta jest emitowana tylko przy rzeczywistej zmianie widocznych pól. Samo `LastEventAt` nie generuje delty.

  `Expire`: sesja w stanie innym niż `idle`, bez zdarzeń ≥ `ActiveTimeoutMinutes` → `idle`. Sesja `idle` bez zdarzeń ≥ `IdleTimeoutMinutes` → usunięta (z subagentami). Subagent bez zdarzeń ≥ `SubagentTimeoutMinutes` → usunięty.

- [ ] **Step 1: Napisz testy `ToolClassifierTests`** (theory): `Read`→Library, `WebFetch`→Library, `ListMcpResourcesTool`→Library, `Edit`→Computer, `Bash`→Computer, `mcp__tfs__get_pull_request`→Computer, `Agent`→Ignored, `null`→Computer.
- [ ] **Step 2: Napisz testy `OfficeStateTests`:**
  - `PreToolUse_Read_puts_session_in_library` i `PostToolUse_returns_to_thinking`.
  - `Tool_event_without_SessionStart_creates_session_lazily` (Review Focus 3).
  - `Subagent_tool_event_updates_subagent_not_session`: `SubagentStart` z `AgentId="a1"`, `AgentType="Explore"`, potem `PreToolUse Grep` z `AgentId="a1"` → subagent `library`, sesja bez zmiany stanu.
  - `Subagent_event_after_Stop_recreates_subagent_lazily` (Review Focus 3).
  - `Stop_sets_idle_and_removes_subagents`.
  - `PermissionRequest_sets_waiting`.
  - `Same_session_id_for_two_users_are_separate_sessions`.
  - `Empty_branch_does_not_erase_known_branch`.
  - `Repeated_identical_event_emits_no_delta`.
  - `Expire_active_to_idle_after_10_min`, `Expire_idle_removed_after_30_min`, `Expire_subagent_after_10_min` (z przesuwaniem `now`).
  - `RemoveUser_removes_sessions_and_subagents`.
- [ ] **Step 3:** `dotnet test --filter "OfficeState|ToolClassifier"` → FAIL.
- [ ] **Step 4:** Zaimplementuj modele, klasyfikator i `OfficeState`.
- [ ] **Step 5:** `dotnet test` → PASS.
- [ ] **Step 6: Commit** `feat: silnik stanu biura`.

---

### Task 5: Ingest API

**Files:**
- Create: `Ingest/HookEventDto.cs`, `Ingest/EventSanitizer.cs`, `Ingest/IngestEndpoints.cs`
- Modify: `Program.cs` (singleton `OfficeState`, `ToolClassifier`)
- Test: `tests/Toper.AgentTeamOffice.Tests/EventSanitizerTests.cs`, `tests/Toper.AgentTeamOffice.Tests/IngestTests.cs`

**Interfaces:**
- Consumes: `ApiKeyService.ResolveAsync` (Task 3), `OfficeState.Apply`, `HookEvent` (Task 4), polityki `"ingest"`/`"ingest-unauth"` (Task 2).
- Produces:
  - `record HookEventDto(int Protocol, string? Event, string? SessionId, string? AgentId, string? AgentType, string? Tool, string? NotificationType, string? Folder, string? Branch, string? Title, string? Ts, string? Client)`. Nieznane pola JSON są ignorowane.
  - `EventSanitizer.Sanitize(HookEventDto dto) -> HookEvent?`: null, gdy brak `Event` albo `SessionId`. Każde pole tekstowe: usunięcie znaków sterujących (`char.IsControl`), trim, przycięcie do 120 znaków (`SessionId`/`AgentId` do 100), pusty string → null.
  - `IOfficeSink.Publish(IReadOnlyList<OfficeDelta>)`: interfejs, przez który ingest przekazuje delty dalej. W tym tasku jest rejestrowana implementacja no-op, w Task 6 zastępuje ją `OfficeBroadcaster`.
  - `POST /api/v1/events`: body to obiekt albo tablica (max 50). Nagłówek `Authorization: Bearer ato_...`. Odpowiedzi: `202` | `400` (zły JSON / brak wymaganych pól we wszystkich elementach) | `401` | `426` (`protocol != 1`) | `429`. Limit body 64 KB.

- [ ] **Step 1: Napisz testy `EventSanitizerTests`:**
  - `Strips_control_chars_and_trims`.
  - `Truncates_to_120`.
  - `Keeps_polish_characters` (`"Zażółć gęślą jaźń"` bez zmian; Review Focus 2).
  - `Missing_session_id_returns_null`.
- [ ] **Step 2: Napisz testy `IngestTests`:**
  - `Valid_event_returns_202_and_updates_state`: po `PreToolUse Read` `OfficeState.Live()` zawiera sesję w `library` z `UserId` właściciela klucza.
  - `Batch_array_is_accepted`.
  - `Missing_key_401`, `Revoked_key_401`.
  - `Protocol_2_returns_426`.
  - `Unknown_fields_are_ignored`: body z `"prompt":"SECRET"` → 202, a `SECRET` nie występuje w żadnym `SessionView`.
  - `Ingest_rate_limited_returns_429`.
- [ ] **Step 3:** `dotnet test` → FAIL.
- [ ] **Step 4:** Zaimplementuj.
- [ ] **Step 5:** `dotnet test` → PASS.
- [ ] **Step 6: Commit** `feat: ingest zdarzeń z hooków`.

---

### Task 6: SignalR – snapshot, delty i wygasanie

**Files:**
- Create: `Office/OfficeHub.cs`, `Office/OfficeBroadcaster.cs`, `Office/ExpiryService.cs`, `Office/UserDirectory.cs`
- Modify: `Program.cs` (`AddSignalR`, `MapHub<OfficeHub>("/hubs/office").RequireAuthorization()`, rejestracje)
- Test: `tests/Toper.AgentTeamOffice.Tests/OfficeHubTests.cs`, `tests/Toper.AgentTeamOffice.Tests/BroadcasterTests.cs`

**Interfaces:**
- Consumes: `OfficeState`, `OfficeDelta`, `OfficeSnapshot`, `UserView` (Task 4), `IOfficeSink` (Task 5).
- Produces:
  - `UserDirectory`: singleton z listą `UserView` dla aktywnych użytkowników **z przypisanym biurkiem**. `Task ReloadAsync()` (z DB, przy starcie i po zmianach admina), `IReadOnlyList<UserView> All`, `bool IsVisible(int userId)`.
  - `OfficeHub`: przy `OnConnectedAsync` wysyła do wywołującego `"snapshot"` z `OfficeSnapshot` (`DeskCount` z opcji, użytkownicy z `UserDirectory`, sesje i subagenci z `OfficeState.Live()` tylko dla widocznych użytkowników). Klient nie wywołuje metod serwera.
  - `OfficeBroadcaster : IOfficeSink, BackgroundService`: buforuje delty i co 100 ms łączy je po (rodzina, Key), gdzie ostatnia wygrywa, a `*Removed` wypiera `*Updated`. Wysyła do `Clients.All` metodą o nazwie `Kind` z payloadem (`SessionView` / `{ key }` / `SubagentView` / `UserView` / `{ userId }`). Delty dla użytkowników niewidocznych w `UserDirectory` są pomijane.
  - `ExpiryService : BackgroundService`: co 15 s wywołuje `OfficeState.Expire(timeProvider.GetUtcNow())` i publikuje delty.
  - Serializacja JSON SignalR: camelCase.

- [ ] **Step 1: Napisz testy:**
  - `BroadcasterTests.Coalesces_updates_for_same_key` (3 × `SessionUpdated` tego samego klucza w oknie → 1 wysłanie z ostatnim stanem).
  - `Removed_supersedes_updated`.
  - `OfficeHubTests.Anonymous_connection_is_rejected`.
  - `Connected_client_receives_snapshot_with_live_session` (klient `HubConnection` z cookie logowania przez `TestServer` handler).
  - `Client_receives_sessionUpdated_after_ingest`.
  - `Reconnect_gets_fresh_snapshot` (rozłącz, zmień stan, połącz → snapshot zawiera zmianę).
  - `Expiry_service_emits_sessionRemoved` (z `FakeTimeProvider` przesuniętym o 41 min).
- [ ] **Step 2:** `dotnet test` → FAIL.
- [ ] **Step 3:** Zaimplementuj, zastąp no-op `IOfficeSink` broadcasterem.
- [ ] **Step 4:** `dotnet test` → PASS.
- [ ] **Step 5: Commit** `feat: SignalR snapshot i delty, wygasanie sesji`.

---

### Task 7: Panel admina (API)

**Files:**
- Create: `Admin/AdminEndpoints.cs`
- Test: `tests/Toper.AgentTeamOffice.Tests/AdminTests.cs`

**Interfaces:**
- Consumes: `AppDbContext`, `ApiKeyService.RevokeAllForUserAsync`/`RevokeAsync`/`Invalidate` (Task 3), `OfficeState.RemoveUser` (Task 4), `UserDirectory.ReloadAsync`, `IOfficeSink` (Task 6).
- Produces (grupa `/api/admin`, polityka `"admin"`):
  - `GET /users` → `[{ id, login, displayName, color, desk, isAdmin, isActive, keyCount }]`.
  - `POST /users` `{ login, displayName, password, color, desk?, isAdmin }` → `201 { id }` | `409` (login albo biurko zajęte) | `400` (hasło < 10 znaków, `color` nie pasuje do `^#[0-9A-Fa-f]{6}$`, `desk` poza `1..DeskCount`).
  - `PUT /users/{id}` `{ displayName, color, desk?, isAdmin, isActive }` → `204` | `409` | `400`. Po zmianie: `UserDirectory.ReloadAsync()` i delta `UserUpdated` albo `UserRemoved` (gdy użytkownik przestał być widoczny). Przy `isActive=false`: `RevokeAllForUserAsync`, `Invalidate`, `OfficeState.RemoveUser` i publikacja delt.
  - `POST /users/{id}/reset-password` `{ password }` → `204`.
  - `GET /keys` → `[{ id, userId, userDisplayName, name, prefix, createdAt, lastUsedAt, revokedAt }]`; `DELETE /keys/{id}` → `204`.
  - Admin nie może dezaktywować ani odebrać uprawnień samemu sobie (`400`).

- [ ] **Step 1: Napisz testy:**
  - `Non_admin_gets_403`.
  - `Create_user_and_assign_desk`.
  - `Duplicate_desk_returns_409`, `Desk_out_of_range_returns_400`.
  - `Deactivate_user_revokes_keys_and_next_ingest_is_401` (Review Focus 5).
  - `Deactivate_user_removes_sessions_from_office_and_broadcasts` (klient huba dostaje `sessionRemoved` albo `userRemoved`; Review Focus 5).
  - `Admin_revokes_key_then_ingest_401`.
  - `Admin_cannot_deactivate_self`.
- [ ] **Step 2:** `dotnet test` → FAIL.
- [ ] **Step 3:** Zaimplementuj.
- [ ] **Step 4:** `dotnet test` → PASS.
- [ ] **Step 5: Commit** `feat: API panelu admina`.

---

### Task 8: Skrypty hooka i konfiguracja do wklejenia

**Files:**
- Create: `hooks/ato-hook.ps1`, `hooks/ato-hook.sh`, `Profile/HookConfigBuilder.cs`, `tests/Toper.AgentTeamOffice.Tests/HookFixtures/{session-start,prompt-with-title,prompt-without-title,pretool-read-main,pretool-grep-subagent,subagent-start,notification-permission,unknown-fields,polish-path,non-git}.json`
- Modify: `Toper.AgentTeamOffice.Web.csproj` (pliki z `hooks/` jako Content → `wwwroot/hooks/`), `Profile/ProfileEndpoints.cs`
- Test: `tests/Toper.AgentTeamOffice.Tests/HookScriptTests.cs`, `tests/Toper.AgentTeamOffice.Tests/HookConfigTests.cs`

**Interfaces:**
- Consumes: payload z Global Constraints; `POST /api/v1/events` (Task 5).
- Produces:
  - Skrypty czytają JSON ze stdin oraz zmienne `ATO_URL`, `ATO_KEY`, opcjonalnie `ATO_DRY_RUN=1`. W trybie dry-run wypisują wyłącznie payload JSON (jedna linia) na stdout i niczego nie wysyłają. `client` = `"ps1/1.0.0"` / `"sh/1.0.0"`. `branch` liczony tylko dla `SessionStart` i `UserPromptSubmit` (`git -C <cwd> branch --show-current`, stderr wyciszony, pomijany przy błędzie albo pustym wyniku). `folder` = ostatni niepusty człon `cwd` po znormalizowaniu `\` i `/`.
  - `ato-hook.ps1`: kompatybilny z Windows PowerShell 5.1. Wysyłka przez `Invoke-RestMethod -TimeoutSec 3`. Całość w `try/catch` z `exit 0`. Twardy limit 5 s: wysyłka w osobnym runspace / `Start-Job` z `Wait-Job -Timeout 5` albo `[System.Net.Http.HttpClient]` z `Timeout = 3 s` (wybór wykonawcy, wymóg: ≤ 5 s w teście). Zapis UTF-8 bez BOM-u w treści żądania.
  - `ato-hook.sh`: bash + `curl --max-time 3 --connect-timeout 2 -sS -o /dev/null`. Parsowanie JSON: `jq`, gdy dostępny, inaczej `python3`. Gdy brak obu, wyjście 0 bez wysyłki. Escapowanie wartości przy budowie JSON-a przez to samo narzędzie (nie ręcznie).
  - `HookConfigBuilder.Build(string os, string publicUrl, string key) -> string`, gdzie `os ∈ {"windows","unix"}`. Zwraca fragment JSON do scalenia z `~/.claude/settings.json`:
    - `env`: `{ "ATO_URL": publicUrl, "ATO_KEY": key }`;
    - `hooks`: dla każdego zdarzenia (`SessionStart`, `SessionEnd`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `SubagentStart`, `SubagentStop`, `Stop`, `Notification`, `PermissionRequest`) wpis `[{ "matcher": "*", "hooks": [{ "type": "command", "command": <cmd>, "async": true }] }]` (`matcher` tylko dla zdarzeń narzędzi i `Notification`/`PermissionRequest`);
    - `<cmd>` dla windows: `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "C:/Users/<UŻYTKOWNIK>/.claude/hooks/ato-hook.ps1"` (placeholder do podmiany opisany w instrukcji), dla unix: `bash "$HOME/.claude/hooks/ato-hook.sh"`.
  - `GET /api/profile/hook-config?os=windows|unix&key=<plaintext>` → `{ settingsJson, scriptUrl, instructions }`. Klucz podaje frontend zaraz po utworzeniu, bo serwer go nie zna. `GET /hooks/ato-hook.ps1|.sh` wymaga zalogowania.

- [ ] **Step 1: Przygotuj fixtures** na wzór payloadów z https://code.claude.com/docs/en/hooks.md. Każdy zawiera pola, które **nie mogą** wyciec: `"prompt": "SECRET_PROMPT"`, `"tool_input": {"file_path": "C:\\SECRET_PATH\\x.cs", "command": "SECRET_CMD"}`, `"transcript_path": "SECRET_TRANSCRIPT"`, `cwd` np. `C:\\Projekty\\Zażółć gęślą\\api\\` (`polish-path.json`). `unknown-fields.json` ma dodatkowo `"tool_response": "SECRET_RESPONSE"` i `"future_field": "SECRET_FUTURE"`.
- [ ] **Step 2: Napisz testy `HookScriptTests`** (theory po skrypcie: ps1 przez `powershell.exe`, sh przez `bash`; test pomijany, gdy interpreter niedostępny):
  - `DryRun_output_contains_no_secrets` dla każdego fixture: wyjście nie zawiera `SECRET`.
  - `DryRun_output_has_expected_fields`: np. `pretool-grep-subagent` → `event=PreToolUse`, `tool=Grep`, `agentId`, `agentType`; brak klucza `tool_input`.
  - `Title_only_from_session_title`: `prompt-with-title` → `title` = wartość `session_title`; `prompt-without-title` → brak `title`.
  - `Folder_is_last_segment_with_polish_chars`: `polish-path` → `folder == "api"` (Review Focus 2).
  - `Non_git_folder_has_no_branch`.
  - `Exits_0_within_5s_when_server_hangs`: lokalny `TcpListener` przyjmuje połączenie i nie odpowiada; `ATO_URL` wskazuje na niego; proces kończy się w ≤ 5,5 s z kodem 0 i pustym stdout/stderr (Review Focus 4).
  - `Exits_0_when_server_down` (port zamknięty).
  - `Sends_event_to_server`: test end-to-end przeciw `TestApp` wystawionemu na Kestrelu na losowym porcie, z prawdziwym kluczem; po wykonaniu skryptu `OfficeState` zawiera sesję.
- [ ] **Step 3: Napisz testy `HookConfigTests`:** `Windows_config_has_async_command_hooks_for_all_events`, `Contains_url_and_key_in_env`, `Endpoint_requires_auth`.
- [ ] **Step 4:** `dotnet test --filter "Hook"` → FAIL.
- [ ] **Step 5:** Zaimplementuj skrypty, builder i endpointy.
- [ ] **Step 6:** `dotnet test` → PASS.
- [ ] **Step 7: Weryfikacja na żywym Claude Code** (lokalnie, `dotnet run`, użytkownik testowy, konfiguracja wklejona do `~/.claude/settings.json`). Sprawdź i zanotuj w `README.md` sekcja „Zweryfikowane pola”:
  - (a) jaką powłoką Claude Code na Windows wykonuje komendy hooków; czy komenda z `powershell.exe ... -File "C:/..."` działa,
  - (b) czy `session_title` przychodzi w `UserPromptSubmit`,
  - (c) czy `agent_id`/`agent_type` są w `PreToolUse` subagenta,
  - (d) wartości `notification_type`,
  - (e) czas startu `ato-hook.ps1` i opóźnienie do zmiany stanu.
  Przy rozbieżności popraw allowlistę albo komendę i fixtures. Brak `session_title` → pusty tytuł, **nigdy** fragment promptu. Przed weryfikacją zrób kopię `~/.claude/settings.json` użytkownika i przywróć ją po teście, chyba że użytkownik zechce zostawić wpis.
- [ ] **Step 8: Commit** `feat: skrypty hooka z allowlistą i generator konfiguracji`.

---

### Task 9: Frontend – szkielet, logowanie, magazyn biura

**Files:**
- Create: `frontend/*` (Vite + Vue 3 + TS), `src/main.ts`, `src/App.vue`, `src/router.ts`, `src/api/http.ts`, `src/api/types.ts`, `src/api/officeHub.ts`, `src/stores/auth.ts`, `src/stores/office.ts`, `src/office/deskModel.ts`, `src/views/LoginView.vue`, `src/views/OfficeView.vue` (na razie lista tekstowa stanu)
- Test: `frontend/tests/officeStore.test.ts`, `frontend/tests/deskModel.test.ts`

**Interfaces:**
- Consumes: kontrakty HTTP i SignalR z Tasków 2–8.
- Produces:
  - `src/api/types.ts`: `SessionView`, `SubagentView`, `UserView`, `OfficeSnapshot` (pola jak w Task 4, camelCase, daty jako string ISO), `type ActorState = 'computer'|'library'|'thinking'|'waiting'|'idle'`.
  - `useOfficeStore` (Pinia): stan `{ deskCount, users: Map<number,UserView>, sessions: Map<string,SessionView>, subagents: Map<string,SubagentView>, connection: 'connecting'|'online'|'offline' }`; akcje `applySnapshot(s)`, `applyDelta(kind: string, payload: unknown)`. `userRemoved` usuwa też sesje i subagentów użytkownika. Gettery `counts` → `{ people, sessions, subagents }` (`people` = użytkownicy z ≥ 1 sesją).
  - `connectOffice(store)` w `officeHub.ts`: `HubConnectionBuilder().withUrl('/hubs/office').withAutomaticReconnect()`, rejestracja handlerów `snapshot` + 6 delt, aktualizacja `connection`. Po `onreconnected` serwer sam przysyła snapshot (Task 6).
  - `buildDeskModel(userId, sessions, subagents) -> DeskModel`: `{ main?: SessionView, helpers: SessionView[], subagents: SubagentView[], overflow: number }`. `main` = sesja o najnowszym `lastEventAt`, `helpers` = pozostałe sesje (od najnowszej), `subagents` = subagenci wszystkich sesji użytkownika od najnowszego, max 5, `overflow` = reszta.
  - `useAuthStore`: `me`, `login()`, `logout()`, `fetchMe()`. Router guard: niezalogowany → `/login`; `/admin` tylko dla `isAdmin`.
  - Trasy: `/login`, `/` (biuro), `/profile`, `/admin`.
  - `vite.config.ts`: `build.outDir = '../src/Toper.AgentTeamOffice.Web/wwwroot'`, `emptyOutDir: true`, dev proxy `/api` i `/hubs` (ws) na `http://localhost:5080`.
  - Backend: `UseDefaultFiles`, `UseStaticFiles`, `MapFallbackToFile("index.html")` dla tras SPA (z wyłączeniem `/api`, `/hubs`, `/hooks`).

- [ ] **Step 1:** Szkielet `npm create vite@latest frontend -- --template vue-ts`, zależności (`pinia`, `vue-router`, `@microsoft/signalr`, `three`, `@types/three`, `vitest`).
- [ ] **Step 2: Napisz testy:**
  - `officeStore.test.ts`: `applySnapshot_replaces_state`; `sessionUpdated_upserts`; `sessionRemoved_removes`; `userRemoved_removes_users_sessions_and_subagents`; `counts`.
  - `deskModel.test.ts`: `main_is_latest_session`; `helpers_are_other_sessions`; `caps_subagents_at_5_with_overflow` (7 subagentów → 5 + `overflow == 2`); `no_sessions_gives_empty_model`.
- [ ] **Step 3:** `npm test` → FAIL.
- [ ] **Step 4:** Zaimplementuj store, model biurka, klienta huba, logowanie, guard i tymczasowy tekstowy widok biura.
- [ ] **Step 5:** `npm test` → PASS; `npm run build` → pliki w `wwwroot`. `dotnet run` + logowanie w przeglądarce + zdarzenie wysłane skryptem w trybie normalnym → stan widoczny w tekstowym widoku bez odświeżania.
- [ ] **Step 6: Commit** `feat: frontend – logowanie, magazyn biura, połączenie na żywo`.

---

### Task 10: Widoki „Mój profil” i „Admin”

**Files:**
- Create: `src/views/ProfileView.vue`, `src/views/AdminView.vue`, `src/components/TopBar.vue` (nawigacja: Biuro, Mój profil, Admin (dla admina), Wyloguj)
- Test: `frontend/tests/profile.test.ts` (logika generowania instrukcji, jeśli wydzielona) albo ręczna weryfikacja poniżej

**Interfaces:**
- Consumes: `/api/profile/*`, `/api/admin/*`, `/hooks/*` (Tasks 3, 7, 8).
- Produces: UI.
  - **Profil:** zmiana hasła; lista kluczy (nazwa, prefiks, utworzony, ostatnio użyty, status, przycisk „Unieważnij”); „Nowy klucz” → modal z kluczem pokazanym raz (przycisk kopiuj, ostrzeżenie „nie zobaczysz go ponownie”), wybór systemu (Windows / macOS-Linux), pobranie skryptu, gotowy JSON z `hook-config` do skopiowania i krótka instrukcja (gdzie zapisać skrypt, jak scalić z istniejącym `settings.json`, restart Claude Code).
  - **Admin:** tabela użytkowników (dodaj, edytuj imię/kolor (input color)/biurko (select 1..DeskCount z zajętymi oznaczonymi)/admin/aktywny, reset hasła), ostrzeżenie przy użytkownikach bez biurka („nie pojawi się w biurze”), tabela wszystkich kluczy z „Unieważnij”. Błędy 400/409 pokazane przy polach.

- [ ] **Step 1:** Zaimplementuj widoki.
- [ ] **Step 2: Weryfikacja ręczna** (`npm run build`, `dotnet run`): admin tworzy użytkownika z biurkiem 3 → użytkownik loguje się → tworzy klucz → kopiuje konfigurację → zdarzenie wysłane skryptem z tym kluczem pojawia się w biurze. Admin dezaktywuje użytkownika → jego sesja znika z biura w otwartej karcie.
- [ ] **Step 3: Commit** `feat: widoki profilu i admina`.

---

### Task 11: Statyczna scena biura i punkt kontrolny wizualny

**Files:**
- Create: `src/scene/OfficeScene.ts`, `src/scene/layout.ts`, `src/scene/assets.ts`, `src/scene/labels.ts`, `frontend/public/models/*` (+ `LICENSE.txt` z informacją o Kenney CC0)
- Modify: `src/views/OfficeView.vue` (canvas sceny zamiast listy; stopka z atrybucją)
- Test: `frontend/tests/layout.test.ts`

**Interfaces:**
- Consumes: `useOfficeStore` (`deskCount`, `users`).
- Produces:
  - `computeLayout(deskCount: number) -> OfficeLayout`: `{ room: { width, depth }, desks: { index: number /*1-based*/, position: [x,z], facing: number /*rad*/, helperSpots: Spot[] /*2*/, subagentSpots: Spot[] /*5, łuk za krzesłem*/, overflowBadgeSpot: [x,z] }[], shelves: { position: [x,z], standSpots: [x,z][] }[], door: [x,z] }`. Siatka rzędów biurek po 4, sala rośnie z liczbą biurek (sensownie do 20), biblioteczka pod jedną ze ścian, drzwi na przeciwnej krawędzi.
  - `class OfficeScene { constructor(container: HTMLElement); setLayout(l: OfficeLayout); setDeskOwner(index: number, user: UserView | null); dispose(); }`: kamera ortograficzna izometryczna (obrót 45°, pochylenie ~35,26°), pan (przeciąganie) i zoom (kółko) z ograniczeniami, bez obrotu; resize; `requestAnimationFrame` z pauzą przy ukrytej karcie.
  - `assets.ts`: `loadAssets() -> Promise<OfficeAssets>` z `GLTFLoader` i cache'em (biurko, krzesło, monitor, regał, drzwi/ściany, postać).
  - `labels.ts`: `createLabel(text: string, className: string) -> CSS2DObject` (ustawia `textContent`, nigdy `innerHTML`).
  - Styl wg karty B szkicu: pastelowa, jasna podłoga, dwie ściany, miękkie światło (hemisphere + directional z cieniami), wizytówka z imieniem na każdym biurku przypisanym użytkownikowi, puste biurka bez wizytówki.

- [ ] **Step 1: Dobór paczek Kenney** (meble biurowe i postacie z animacjami idle/walk/sit oraz, jeśli są, interact/typing). **Zapytaj użytkownika o zgodę na pobranie**, podając nazwy paczek, adres i rozmiar. Skopiuj tylko potrzebne GLB do `public/models/`.
- [ ] **Step 2: Napisz testy `layout.test.ts`:** `creates_deskCount_desks`, `desks_do_not_overlap` (min. odstęp), `each_desk_has_2_helper_and_4_subagent_spots`, `room_grows_with_desk_count`.
- [ ] **Step 3:** `npm test` → FAIL; zaimplementuj `computeLayout`; `npm test` → PASS.
- [ ] **Step 4:** Zaimplementuj scenę, assety i etykiety; podłącz do `OfficeView` (biurka i wizytówki z `users`, bez postaci).
- [ ] **Step 5: Punkt kontrolny wizualny.** Zrób zrzut ekranu sceny z 12 biurkami i kilkoma wizytówkami, pokaż go użytkownikowi obok karty B szkicu i **poczekaj na akceptację** albo uwagi przed Task 12.
- [ ] **Step 6: Commit** `feat: statyczna scena biura izometrycznego`.

---

### Task 12: Postacie na żywo

**Files:**
- Create: `src/scene/Character.ts`, `src/scene/animations.ts`
- Modify: `src/scene/OfficeScene.ts` (synchronizacja postaci ze store), `src/views/OfficeView.vue`, `src/components/TopBar.vue` (liczniki i status połączenia)
- Test: `frontend/tests/animations.test.ts`, `frontend/tests/characterPlan.test.ts`

**Interfaces:**
- Consumes: `buildDeskModel` (Task 9), `OfficeLayout`, `OfficeScene`, `createLabel` (Task 11), `ActorState`.
- Produces:
  - `animations.ts`: `poseFor(state: ActorState) -> { anim: 'type'|'browse'|'leanBack'|'raiseHand'|'sitIdle', at: 'desk'|'shelf', bubble: '…'|'!'|null, monitorOn: boolean }`, mapowanie dokładnie wg tabeli §8.3 specyfikacji: computer → type/desk/null/on; library → browse/shelf/null/on; thinking → leanBack/desk/'…'/on; waiting → raiseHand/desk/'!'/on; idle → leanBack/desk/null/off.
  - `planCharacters(desk: DeskModel, layout desk, shelves) -> CharacterPlan[]`: `{ id: string /*klucz sesji lub subagenta*/, kind: 'main'|'helper'|'subagent', label: string, state: ActorState, home: [x,z], scale: number /*subagent ~0.75*/, tint: 'base'|'light' }`. Etykieta głównej postaci = `displayName`, pomocnika = `displayName · folder`, subagenta = `${displayName} · ${agentType ?? 'agent'}`.
  - `class Character { constructor(assets, plan); update(plan: CharacterPlan); tick(dt: number); enter(from door); leave(to door, onDone); dispose(); }`: maszyna stanów z chodzeniem po prostej/łamanej do celu (`at`), odtwarzaniem animacji (fallback do idle, gdy w paczce brak klipu), dymkiem i odznaką. Zmiana na `library` krótsza niż ~1 s nie wysyła postaci do regału, a powrót na biurko następuje po ≥ 1 s od ostatniego `library`. Stan na ekranie nigdy nie odstaje od store o więcej niż ~3 s.
  - Nad biurkiem tabliczka zadania głównej sesji: linia 1 `folder · branch`, linia 2 `title` (skrót, pełny w `title` tooltipa); bez tytułu tylko linia 1. Pomocnicy mają własne mniejsze tabliczki. `overflow > 0` → odznaka `+N` przy biurku.
  - Kolor koszulki = `user.color`, subagenci jaśniejszy odcień (np. +35% jasności).
  - `TopBar`: „aktywne osoby / sesje / subagenci” z `counts` i kropka statusu połączenia (online/łączenie/offline).

- [ ] **Step 1: Napisz testy:**
  - `animations.test.ts`: tabela `poseFor` dla 5 stanów.
  - `characterPlan.test.ts`: `main_label_is_display_name`; `subagent_label_has_agent_type_or_agent`; `helper_label_has_folder`; `subagents_use_desk_subagent_spots`; `subagent_scale_smaller`.
- [ ] **Step 2:** `npm test` → FAIL; zaimplementuj `animations.ts` i `planCharacters`; `npm test` → PASS.
- [ ] **Step 3:** Zaimplementuj `Character` i synchronizację w `OfficeScene` (diff planów po `id`: nowe → `enter`, zniknięte → `leave`, pozostałe → `update`).
- [ ] **Step 4: Weryfikacja ręczna z prawdziwym Claude Code:** sesja z promptem, który czyta pliki (postać idzie do regału), edytuje plik (pisze przy komputerze), uruchamia subagenta Explore (pojawia się mała postać „Imię · Explore”, chodzi do regału), prosi o zgodę (podniesiona ręka), kończy turę (bezczynna). Druga sesja tej samej osoby → pomocnik z tabliczką. Zamknięcie sesji → postać wychodzi drzwiami. Zrzuty ekranu pokaż użytkownikowi.
- [ ] **Step 5: Commit** `feat: postacie na żywo i animacje stanów`.

---

### Task 13: Docker, stack Portainera, nginx i README

**Files:**
- Create: `deploy/Dockerfile`, `deploy/docker-compose.yml`, `deploy/nginx/agent-team-office.conf`
- Modify: `README.md` (istniejący: dopisz sekcje wdrożenia i instalacji, zachowując styl)
- Modify: `Program.cs` (forwarded headers, HSTS)
- Test: `tests/Toper.AgentTeamOffice.Tests/ForwardedHeadersTests.cs`

**Interfaces:**
- Consumes: całą aplikację.
- Produces:
  - `Dockerfile` (kontekst: root repo): etap `node:22-alpine` → `npm ci && npm run build`; etap `mcr.microsoft.com/dotnet/sdk:10.0` → `dotnet publish -c Release`; runtime `mcr.microsoft.com/dotnet/aspnet:10.0`, użytkownik nie-root, `ASPNETCORE_HTTP_PORTS=8080`, `ATO_DATA_DIR=/data`, `VOLUME /data`, `HEALTHCHECK` na `/healthz`.
  - `docker-compose.yml` (do wklejenia jako stack w Portainerze): usługa `agent-team-office`, `restart: unless-stopped`, wolumen nazwany `agent-team-office-data:/data`, zmienne `ATO_PUBLIC_URL`, `ATO_ADMIN_LOGIN`, `ATO_ADMIN_PASSWORD`, `ATO_KNOWN_PROXIES`, `ATO_DESK_COUNT`; bez `ports:` na świat, tylko `expose: 8080` i sieć współdzielona z nginx (nazwa sieci jako zmienna z komentarzem).
  - `agent-team-office.conf`: `server` 80 → 301 na https; `server` 443 z `ssl_certificate` (placeholdery), `location /` → `proxy_pass http://agent-team-office:8080`, nagłówki `Host`, `X-Forwarded-For`, `X-Forwarded-Proto`; `location /hubs/` z `proxy_http_version 1.1`, `Upgrade $http_upgrade`, `Connection "upgrade"`, `proxy_read_timeout 1h`, `proxy_buffering off`; `location /api/v1/events` z `client_max_body_size 64k`.
  - `Program.cs`: `UseForwardedHeaders` z `XForwardedFor | XForwardedProto`, `KnownProxies`/`KnownNetworks` z `ATO_KNOWN_PROXIES`; `UseHsts()` poza Development; ingest odrzuca żądania z `Request.IsHttps == false` poza Development (`400` z komunikatem „HTTPS wymagany”).
  - `README.md` (po polsku): czym jest projekt; wdrożenie krok po kroku (build obrazu albo stack w Portainerze, zmienne, konfiguracja nginx, pierwszy login admina); instrukcja dla członka zespołu (konto od admina → Mój profil → klucz → skrypt → wklejenie do `settings.json` → restart Claude Code); co jest wysyłane, a co nie (lista pól allowlisty); sekcja „Zweryfikowane pola” z Task 8; kopia zapasowa (plik `agentteamoffice.db` z wolumenu).

- [ ] **Step 1: Napisz testy `ForwardedHeadersTests`:** `Ingest_over_http_without_forwarded_proto_returns_400_in_production`, `Ingest_with_forwarded_proto_https_from_known_proxy_is_accepted`, `Forwarded_proto_from_unknown_proxy_is_ignored`.
- [ ] **Step 2:** `dotnet test` → FAIL; zaimplementuj; `dotnet test` → PASS.
- [ ] **Step 3:** `docker build -f deploy/Dockerfile -t agent-team-office:dev .` → sukces.
- [ ] **Step 4: Smoke test kontenera:** `docker run` z wolumenem tymczasowym i `ASPNETCORE_ENVIRONMENT=Development` (żeby pominąć wymóg HTTPS lokalnie) → `/healthz` 200, logowanie admina w przeglądarce, utworzenie klucza, `ato-hook.ps1` z `ATO_URL=http://localhost:<port>` wysyła zdarzenie, które pojawia się w biurze. Restart kontenera → konta i klucze zostają (wolumen).
- [ ] **Step 5:** Uruchom całość testów: `dotnet test` i `npm test` → PASS.
- [ ] **Step 6: Commit** `feat: obraz Docker, stack Portainera, konfiguracja nginx i README`.

Samo wdrożenie na serwer użytkownika (Portainer) nie jest częścią planu. To osobny krok po akceptacji użytkownika (skill `deploy-portainer`).
