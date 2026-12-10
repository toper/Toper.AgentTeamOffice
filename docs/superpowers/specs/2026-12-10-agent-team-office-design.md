# Toper.AgentTeamOffice – wspólne biuro agentów Claude Code zespołu

*Dokument projektowy · 2026-12-10*

## 1. Po co to jest

Zespół około 10 osób pracuje z Claude Code. Chcemy jednej strony WWW, na którą każdy z zespołu może wejść i **na żywo zobaczyć, kto nad czym pracuje i co robią jego agenci**. Strona pokazuje biuro w stylu izometrycznym. Każdy członek zespołu ma w nim swoje stałe biurko i postać podpisaną swoim imieniem. Kiedy jego Claude Code tworzy subagentów, pojawiają się oni jako osobne postacie, też podpisane jego imieniem.

Inspiracja: [agent-town-claude-code](https://github.com/samsonchen/agent-town-claude-code) (Apache-2.0). Tamto narzędzie jest jednoosobowe, lokalne i desktopowe. U nas biuro jest wspólne, webowe, hostowane w Dockerze pod własną domeną i ma inny wygląd. Z oryginału bierzemy tylko ideę i model zdarzeń, kodu nie przenosimy.

**Sukces:** cały zespół ma stronę otwartą w tle albo na dużym ekranie i bez pytania nikogo widzi, kto teraz pracuje, w jakim katalogu i na jakiej gałęzi, czy jego agent pisze, szuka, myśli albo czeka na zgodę, i ile subagentów właśnie pracuje.

## 2. Cele, nie-cele, anty-cele

**Cele (v1)**
- Biuro izometryczne na żywo. Opóźnienie od zdarzenia w Claude Code do zmiany na ekranie: docelowo poniżej 2 s. To cel „best effort”, nie twarde kryterium odbioru. Na Windowsie wlicza się w nie start skryptu hooka.
- Postać osoby i postacie jej subagentów, podpisane imieniem. Subagent podpisany jest „Imię · typ_agenta”, np. „Marek · Explore”.
- Przy każdej aktywnej sesji widać „nazwę zadania” = **nazwa katalogu + gałąź gita + tytuł sesji**.
- Stany postaci: przy komputerze, przy biblioteczce, myśli (odchylona na krześle), czeka na zgodę, bezczynna, nieobecna.
- Konta zakładane przez admina: login i hasło do strony, jeden lub więcej kluczy dla hooków.
- Hook instalowany u każdego przez wklejenie gotowego fragmentu konfiguracji.

**Nie-cele (v1, świadomie odłożone)**
- Treść promptów, odpowiedzi agentów, ścieżki plików, komendy shella.
- Historia, statystyki, raporty czasu pracy.
- Dźwięki, czat, sterowanie agentami ze strony.
- Generowanie tytułów przez LLM (jak Haiku w oryginale).
- Wiele pokoi lub pięter, samodzielna rejestracja, SSO.
- Dedykowany widok mobilny (strona ma się po prostu nie rozsypać na tablecie).

**Anty-cele (jeśli to się stanie, projekt jest porażką, nawet jeśli „działa”)**
- **Prompt, ścieżka pliku, komenda albo treść kodu opuszcza komputer członka zespołu.** Filtrowanie odbywa się u źródła, w skrypcie hooka, a nie na serwerze.
- **Hook spowalnia Claude Code** albo psuje sesję, gdy serwer jest wyłączony lub nieosiągalny.
- Biuro widoczne dla kogoś spoza zespołu (bez logowania).
- Klucz lub hasło przesyłane czystym HTTP albo zapisane na serwerze otwartym tekstem.

## 3. Ograniczenia

- Hostowanie: jeden host z Dockerem zarządzany przez Portainer, nginx jako reverse proxy z TLS, domena wskazana na ten host, dostęp z internetu. Skala: około 10 użytkowników, kilkanaście równoległych sesji, dziesiątki subagentów naraz.
- Stack wybrany przez właściciela (wariant A): **ASP.NET Core + SignalR + SQLite, frontend Vue 3 + Three.js**.
- Claude Code u członków zespołu: Windows i prawdopodobnie macOS/Linux. Hook musi działać na obu rodzinach systemów bez instalowania dodatkowych runtime'ów.
- Źródło danych to wyłącznie hooki Claude Code (dokumentacja: https://code.claude.com/docs/en/hooks.md). Nie odczytujemy plików transkryptów.

## 4. Rozważone sposoby budowy

| Wariant | Opis | Za | Przeciw |
|---|---|---|---|
| **A (wybrany)** | ASP.NET Core + SignalR + SQLite; Vue 3 + Three.js z kamerą ortograficzną, low-poly modele 3D (Kenney CC0) z animacjami | Stack właściciela; izometria „za darmo” z kamery; płynne animacje chodzenia/siedzenia bez rysowania każdej pozy | Jednorazowa praca nad doborem i spięciem modeli 3D |
| B | Ten sam serwer, biuro 2D w PixiJS ze sprite'ami izometrycznymi | Lżejsze, ostre, prostsze koncepcyjnie | Każda poza × kierunek musi być narysowana; brak spójnych darmowych izometrycznych postaci |
| C | Node/TypeScript (Fastify + WebSocket) + Three.js | Jeden język wszędzie | Nie jest to codzienny stack właściciela, więc utrzymanie będzie wolniejsze |

Wybrano **A**: łączy wybrany wygląd (izometryczne nowoczesne biuro, pastelowe 2.5D) z najtańszą drogą do animacji i ze stackiem właściciela.

## 5. Architektura

```
 Komputer członka zespołu                         Host z Dockerem
 ┌──────────────────────────┐   HTTPS POST       ┌──────────────────────────────┐
 │ Claude Code              │  /api/v1/events    │ ASP.NET Core (jeden kontener)│
 │  └ hooki (async command) │ ─────────────────▶ │  ├ Ingest API (klucz Bearer) │
 │     └ ato-hook.ps1 / .sh  │  tylko metadane    │  ├ Silnik stanu (w pamięci)  │
 │       filtruje i wysyła  │                    │  ├ SignalR hub /hubs/office  │──▶ przeglądarki
 └──────────────────────────┘                    │  ├ Auth cookie + panel admina│    (Vue + Three.js)
                                                 │  └ SQLite (/data): konta,    │
                                                 │     klucze (hash), biurka    │
                                                 └──────────────────────────────┘
```

**API i strona WWW działają w jednym kontenerze** (wymóg właściciela): ta sama aplikacja ASP.NET Core serwuje API dla hooków, hub SignalR i zbudowany frontend Vue z `wwwroot`. Jeden obraz, jedna usługa w stacku, jedna domena. Dzięki temu nie trzeba konfigurować CORS. TLS kończy się na nginx przed kontenerem (stack w Portainerze, patrz §10).

## 6. Skrypt hooka (strona klienta)

### 6.1 Rejestracja
W `~/.claude/settings.json` użytkownika (poziom użytkownika, działa we wszystkich projektach) rejestrujemy **hooki typu `command` z `"async": true`**. Typu `http` nie używamy, bo wysłałby cały JSON zdarzenia, razem z promptem i `tool_input`. Async sprawia, że Claude Code nie czeka na skrypt.

Zdarzenia: `SessionStart`, `SessionEnd`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `SubagentStart`, `SubagentStop`, `Stop`, `Notification` (interesują nas `permission_prompt`, `idle_prompt`), `PermissionRequest`.

Hook dla `PermissionRequest` jest czysto obserwacyjny. Nie wypisuje niczego na stdout i zawsze kończy się kodem 0, więc nigdy nie wpływa na decyzję o uprawnieniach.

### 6.2 Co skrypt robi
1. Czyta JSON zdarzenia ze stdin.
2. Buduje **nowy** obiekt wyłącznie z dozwolonych pól (allowlista, nie blocklista):

| Pole wysyłane | Źródło | Uwagi |
|---|---|---|
| `protocol` | stała `1` | wersja protokołu |
| `event` | `hook_event_name` | |
| `sessionId` | `session_id` | |
| `agentId`, `agentType` | `agent_id`, `agent_type` | tylko gdy zdarzenie pochodzi z subagenta |
| `tool` | `tool_name` | sama nazwa narzędzia, **bez** `tool_input` |
| `notificationType` | `notification_type` | tylko dla `Notification` |
| `folder` | `basename(cwd)` | **tylko ostatni człon ścieżki** |
| `branch` | `git -C <cwd> branch --show-current` | liczone przy `SessionStart` i `UserPromptSubmit`; gdy to nie repo, pole pomijamy |
| `title` | `session_title` | tylko gdy pole istnieje w `UserPromptSubmit`; **pole `prompt` nigdy nie jest czytane do wysyłki** |
| `ts` | zegar lokalny, ISO 8601 UTC | |
| `client` | wersja skryptu | do diagnostyki |

3. Wysyła `POST {ATO_URL}/api/v1/events` z nagłówkiem `Authorization: Bearer {ATO_KEY}`, timeout 3 s. Każdy błąd jest połykany, a skrypt zawsze kończy się kodem 0 i niczego nie wypisuje.

**Dostarczanie jest „best effort” (decyzja projektanta):** zdarzenie, którego nie udało się wysłać, przepada. Nie ma kolejki ani ponawiania. Serwer jest odporny na zgubione zdarzenia (§7.2: sesja tworzona leniwie, wygasanie). Twardy limit życia procesu skryptu wynosi 5 s (timeout żądania + twarde zakończenie), żeby przy zawieszonym serwerze nie mnożyły się procesy. Każde zdarzenie uruchamia osobny proces. Przy `async: true` nie blokuje to Claude Code, ale na Windowsie zimny start PowerShella kosztuje ~0,3–1 s. Wykonawca mierzy to na prototypie. Jeśli opóźnienie lub obciążenie okaże się dokuczliwe, dopuszczalne jest zastąpienie skryptów małym natywnym programem (np. .NET single-file / AOT) o tej samej allowliście. Pomijanie lub łączenie zdarzeń po stronie klienta jest dopuszczalne, jeśli stan na ekranie nadal nadąża za rzeczywistością (§8.3).

Konfiguracja przez zmienne `ATO_URL` i `ATO_KEY` w bloku `env` tego samego `settings.json`.

### 6.3 Dwie wersje
- `ato-hook.ps1`: Windows PowerShell 5.1+ (wbudowany w Windows), `ConvertFrom-Json` / `Invoke-RestMethod`.
- `ato-hook.sh`: bash + `curl`. Do parsowania JSON-a bez zależności od `jq` (decyzja wykonawcy: `jq`, jeśli jest dostępny, z fallbackiem, albo `python3`, albo minimalny parser). Wymóg: zero instalacji poza tym, co typowo jest na macOS/Linux.

Obie wersje mają identyczną allowlistę i są pokryte tym samym zestawem testów na przykładowych payloadach (w tym z promptem i `tool_input`, które **nie mogą** pojawić się w wyjściu).

### 6.4 Instalacja u użytkownika
Na stronie „Mój profil” użytkownik generuje klucz i dostaje:
- link do pobrania skryptu ze strony (skrypt serwowany przez aplikację, wersjonowany),
- gotowy fragment JSON do wklejenia do `~/.claude/settings.json`, z wpisanym `ATO_URL`, `ATO_KEY` i ścieżką do skryptu dla wybranego systemu.

Opcjonalnie (decyzja wykonawcy, jeśli tanie): jednolinijkowy instalator, który pobiera skrypt i scala wpis w `settings.json`. Wymaga ostrożnego scalania z istniejącymi hookami użytkownika.

## 7. Serwer

### 7.1 Ingest API
- `POST /api/v1/events` przyjmuje jedno zdarzenie (opcjonalnie tablicę). Autoryzacja kluczem Bearer: serwer porównuje SHA-256 klucza z hashami w bazie.
- Odpowiedzi: `202` przyjęte, `401` zły lub unieważniony klucz, `400` zły format, `426` nieobsługiwana wersja protokołu, `429` przekroczony limit (rate limit per klucz, np. 20 zdarzeń/s z burstem).
- Przyjęcie zdarzenia nie czeka na nic poza aktualizacją stanu w pamięci.
- Pola tekstowe są przycinane (`folder`, `branch`, `title` do 120 znaków) i oczyszczane ze znaków sterujących. Na froncie wyświetlane są wyłącznie jako tekst, nigdy jako HTML.

### 7.2 Silnik stanu (w pamięci)
Stan na żywo **nie jest zapisywany w bazie**. Po restarcie serwera sesje odbudowują się z kolejnych zdarzeń.

Model: `Użytkownik 1─* Sesja 1─* Subagent`. **Klucz sesji = (użytkownik, `sessionId`)**. Użytkownika wyznacza klucz API, a ten sam użytkownik może pisać z kilku maszyn i kluczy. **Sesja i subagent są tworzeni leniwie** przy pierwszym zdarzeniu, które ich dotyczy, nie tylko przy `SessionStart`/`SubagentStart`. Dzięki temu po restarcie serwera albo zgubionym zdarzeniu biuro samo się odtwarza.

Jeśli w praktyce zdarzenia narzędzi z subagentów nie mają `agent_id`, dopuszczalne jest zdegradowane zachowanie: subagenci tylko pojawiają się i znikają (`SubagentStart`/`SubagentStop`), a czynności narzędzi przypisuje się sesji. Sesja ma: `sessionId`, `folder`, `branch`, `title`, `stan`, `ostatnieZdarzenie`, `ostatnieNarzędzie`. Subagent ma: `agentId`, `agentType`, `stan`.

**Klasyfikacja narzędzi** (po stronie serwera, łatwa do zmiany w konfiguracji):
- **biblioteczka:** `Read`, `Grep`, `Glob`, `WebSearch`, `WebFetch`, `LSP`, `ToolSearch`, `ListMcpResources*`, `ReadMcpResource*`
- **komputer:** `Edit`, `Write`, `MultiEdit`, `NotebookEdit`, `Bash`, `PowerShell` i domyślnie wszystkie pozostałe, w tym narzędzia MCP
- **ignorowane jako czynność:** `Task`/`Agent` (tworzenie subagenta obsługują `SubagentStart`/`SubagentStop`)

**Przejścia stanów** (dla sesji, gdy zdarzenie nie ma `agentId`, albo dla subagenta, gdy ma):

| Zdarzenie | Nowy stan |
|---|---|
| `SessionStart` | sesja pojawia się → `bezczynna` |
| `UserPromptSubmit` | `myśli`; aktualizuje `branch`, `title` |
| `PreToolUse` | `komputer` lub `biblioteczka` wg klasyfikacji |
| `PostToolUse`, `PostToolUseFailure` | `myśli` |
| `PermissionRequest`, `Notification:permission_prompt` | `czeka_na_zgodę` |
| `Stop`, `Notification:idle_prompt` | `bezczynna` (subagenci sesji, którzy jeszcze są, zostają usunięci) |
| `SubagentStart` | nowy subagent → `myśli` |
| `SubagentStop` | subagent znika |
| `SessionEnd` | sesja znika |

**Wygasanie** (hooki nie wysyłają heartbeatu):
- Stan aktywny (`myśli`/`komputer`/`biblioteczka`/`czeka_na_zgodę`) bez zdarzeń przez 10 min → `bezczynna`.
- `bezczynna` bez zdarzeń przez 30 min → sesja znika.
- Subagent bez zdarzeń przez 10 min → znika.

Wartości czasów konfigurowalne zmiennymi środowiskowymi.

### 7.3 SignalR
- Hub `/hubs/office`, dostępny tylko dla zalogowanych.
- Po połączeniu klient dostaje **pełny snapshot** (wszyscy użytkownicy z biurkami, wszystkie aktywne sesje i subagenci), a potem **delty** (`sessionUpdated`, `sessionRemoved`, `subagentUpdated`, `subagentRemoved`, `userUpdated`).
- Delty dla tego samego obiektu można łączyć w oknie ~100 ms, żeby burza narzędzi nie zalewała przeglądarek.

### 7.4 Konta i uwierzytelnianie
- SQLite (EF Core), plik w wolumenie `/data`.
- Tabele: `Users` (login, imię wyświetlane, hash hasła przez `PasswordHasher`, kolor postaci, numer biurka, flaga admina, aktywny), `ApiKeys` (użytkownik, nazwa np. „laptop”, SHA-256 klucza, prefiks do rozpoznania, utworzony, ostatnio użyty, unieważniony).
- Logowanie do strony: cookie auth (HttpOnly, Secure, SameSite=Lax), ochrona przed brute-force (limit prób na login/IP).
- Klucz: losowe 32 bajty, format np. `ato_<prefiks>_<sekret>`, pokazywany **raz** przy utworzeniu.
- Pierwszy admin tworzony przy starcie ze zmiennych środowiskowych (`ATO_ADMIN_LOGIN`, `ATO_ADMIN_PASSWORD`), jeśli baza jest pusta.

## 8. Frontend

Vue 3 + Vite, zbudowany do `wwwroot` i serwowany przez tę samą aplikację.

**Widoki**
- **Logowanie.**
- **Biuro** (główny widok, pełny ekran).
- **Mój profil:** zmiana hasła, lista moich kluczy (dodaj/unieważnij), instrukcja i fragment konfiguracji hooka.
- **Admin:** użytkownicy (dodaj, edytuj imię/kolor/biurko, reset hasła, dezaktywuj), klucze wszystkich użytkowników (unieważnianie).

### 8.1 Scena biura (Three.js)
- Kamera ortograficzna w klasycznym rzucie izometrycznym, z lekkim przesuwaniem i zoomem myszą, bez obracania. Wygląd zatwierdzony na szkicu „B. Izometryczne nowoczesne biuro”: pastelowo, jasna podłoga, dwie ściany, czysto. Szkic: [assets/2026-12-10-szkice-stylu-biura.html](assets/2026-12-10-szkice-stylu-biura.html), karta B. **Wczesny punkt kontrolny:** zanim powstanie logika stanów, wykonawca pokazuje właścicielowi statyczną scenę z dobranymi modelami do akceptacji.
- Jedna sala z **konfigurowalną liczbą stanowisk, domyślnie 12** (10 osób + zapas). Układ biurek generowany w siatce na podstawie liczby stanowisk, sensownie do ~20. Biurko przypisuje admin. Jedno biurko = jeden użytkownik (walidacja w panelu). Użytkownik bez biurka nie pojawia się w biurze, a panel admina to sygnalizuje. Do tego **wspólna biblioteczka** (regały) i wejście (drzwi), którym postacie przychodzą i wychodzą.
- Modele: paczki **Kenney (CC0)** z meblami biurowymi i postaciami z animacjami (idle, walk, sit, typing/interact). Dobór konkretnych paczek należy do wykonawcy. Kolor koszulki postaci = kolor użytkownika. Atrybucja w stopce, choć CC0 jej nie wymaga.
- Etykiety (imiona, nazwy zadań, dymki) jako nakładka HTML (`CSS2DRenderer`), żeby tekst był ostry.

### 8.2 Co widać przy biurku
- **Wizytówka na biurku:** zawsze imię. Gdy nikt nie pracuje, biurko jest puste, a postać nieobecna.
- **Postać użytkownika** reprezentuje jego **najświeższą aktywną sesję**. Nad biurkiem tabliczka zadania: `folder · branch` w pierwszej linii i `tytuł` w drugiej (skrócony, pełny w tooltipie). Gdy tytułu nie ma, tabliczka ma jedną linię `folder · branch`. To pełnoprawny stan, nie błąd.
- **Kolejne równoległe sesje** tej samej osoby to postacie-pomocnicy przy stołkach obok jej biurka, każda z własną tabliczką zadania.
- **Subagenci:** mniejsze postacie w kolorze użytkownika (jaśniejszy odcień), z etykietą „Imię · typ”. Do 5 miejsc na łuku za krzesłem „szefa”, przy większej liczbie odznaka `+N`. Gdy subagent korzysta z narzędzia biblioteczki, idzie do regału, a potem wraca.

### 8.3 Stany → animacje

| Stan | Co robi postać |
|---|---|
| `komputer` | siedzi przy biurku i pisze, monitor świeci |
| `biblioteczka` | idzie do regału, stoi i „przegląda” |
| `myśli` | siedzi odchylona na krześle, dymek „…” |
| `czeka_na_zgodę` | podniesiona ręka, wyraźny znacznik nad głową (np. pomarańczowy „!”) |
| `bezczynna` | siedzi odchylona bez dymka, monitor przygaszony |
| sesja zniknęła | postać wstaje i wychodzi drzwiami |

Zmiany stanu krótsze niż ~1 s można wygładzić (np. nie wysyłać postaci do regału na 200 ms `Read`). Szczegóły należą do wykonawcy, z zasadą: stan na ekranie nigdy nie odstaje od rzeczywistości o więcej niż kilka sekund.

Na wąskim pasku u góry: liczba aktywnych osób, sesji i subagentów oraz status połączenia z serwerem.

## 9. Bezpieczeństwo i prywatność (podsumowanie)
- Allowlista pól w skrypcie hooka: prompty, `tool_input`, pełne ścieżki i komendy nie opuszczają komputera.
- Tylko HTTPS (wymuszane na reverse proxy; aplikacja ustawia HSTS i odrzuca klucze przychodzące czystym HTTP, jeśli dostanie taką informację z nagłówków proxy).
- Klucze i hasła wyłącznie jako hashe. Klucz pokazywany raz.
- Wszystkie widoki i hub za logowaniem. Ingest tylko z ważnym kluczem.
- Tekst z hooków renderowany jako tekst (bez `v-html`).
- Dezaktywacja użytkownika unieważnia jego klucze i natychmiast usuwa jego sesje z biura.

## 10. Wdrożenie
- Jeden obraz Docker (multi-stage: build frontendu w Node, `dotnet publish`, runtime `aspnet`), port 8080, wolumen `/data` (SQLite).
- **Środowisko właściciela:** host zarządzany przez **Portainer**, przed kontenerami stoi **nginx** (reverse proxy z TLS). Aplikacja jest **dostępna z internetu**, bo zespół pracuje z domu. Bez VPN-a.
- Wdrożenie jako **stack w Portainerze** (`docker-compose.yml` do wklejenia jako stack, bez Caddy). Kontener nie publikuje portu na świat, tylko do sieci, w której widzi go nginx. Sposób dostarczenia obrazu (rejestr vs budowanie na hoście przez Portainer) wybiera wykonawca, zależnie od tego, co jest dostępne.
- **W repo trzeba dostarczyć gotowy fragment konfiguracji nginx** dla domeny:
  - `proxy_pass` do kontenera,
  - nagłówki `X-Forwarded-For` / `X-Forwarded-Proto` / `Host`,
  - **obsługa WebSocket dla `/hubs/`** (`proxy_http_version 1.1`, `Upgrade`, `Connection "upgrade"`, wydłużony `proxy_read_timeout`),
  - przekierowanie HTTP→HTTPS,
  - rozsądny `client_max_body_size` dla `/api/v1/events`.
- Aplikacja ufa nagłówkom forwarded tylko od proxy (`ForwardedHeaders` z ustawioną znaną siecią/adresem nginx), dzięki czemu cookie `Secure`, HSTS i odrzucanie nie-HTTPS działają poprawnie.
- Ponieważ strona jest wystawiona do internetu: limity prób logowania (per login i per IP), rate limit na ingest per klucz i per IP dla nieudanych autoryzacji, brak jakichkolwiek publicznych endpointów poza `/login`, `/api/v1/events` (tylko z kluczem), `/healthz` i statycznymi plikami strony logowania.
- Konfiguracja przez zmienne środowiskowe: konto admina, czasy wygasania, publiczny URL (do generowania fragmentu hooka), limity.
- Health check `/healthz`.
- Kopia zapasowa: plik SQLite z wolumenu.

## 11. Co zostaje wykonawcy
- Dobór konkretnych paczek Kenney, układ sali, kolory i oświetlenie w ramach zatwierdzonego stylu B.
- Wersja .NET (zalecana aktualna LTS), struktura projektu, biblioteki pomocnicze (np. TresJS vs czysty Three.js).
- Parser JSON w `ato-hook.sh`, opcjonalny jednolinijkowy instalator.
- Wygładzanie animacji i dokładne progi.
- **Weryfikacja nazw pól** w payloadach hooków na aktualnej dokumentacji i na żywym Claude Code przed implementacją allowlisty (szczególnie `session_title`, `agent_id`/`agent_type` w zdarzeniach narzędzi i `notification_type`). Jeśli `session_title` nie jest dostępny, tytuł zostaje pusty. **Nie wolno** wtedy zastępować go fragmentem promptu.

## 12. Decyzje podjęte przez projektanta (do sprawdzenia przez właściciela)
- Hook jako async `command` + skrypt z allowlistą zamiast hooka `http`.
- Klasyfikacja narzędzi (biblioteczka/komputer) i to, że narzędzia MCP liczą się jako „komputer”.
- Dodatkowy stan `czeka_na_zgodę` (podniesiona ręka).
- Progi wygasania: 10 min aktywny → bezczynny, 30 min bezczynny → wychodzi.
- Najświeższa sesja = główna postać, pozostałe sesje = pomocnicy; maksymalnie 5 subagentów widocznych przy biurku, reszta jako `+N`.
- 12 stanowisk w jednej sali.
- Stan na żywo tylko w pamięci, bez historii w bazie.
- TLS na istniejącym nginx przed Portainerem; w repo gotowy fragment konfiguracji nginx z obsługą WebSocket.
- Dostarczanie zdarzeń „best effort”: bez kolejki i ponawiania, twardy limit 5 s na proces hooka; zgoda na natywny program zamiast skryptów, jeśli PowerShell okaże się za wolny.
- Sesja identyfikowana przez (użytkownik, `sessionId`), tworzona leniwie przy pierwszym zdarzeniu.
- Brak tytułu sesji → tabliczka `folder · branch`.
- Liczba biurek konfigurowalna (domyślnie 12), jedno biurko na osobę.
- Cel < 2 s jako „best effort”.
- Wczesny punkt kontrolny wizualny: statyczna scena do akceptacji przed logiką stanów.
