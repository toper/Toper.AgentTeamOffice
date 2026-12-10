# Plugin Claude Code „biuro” z samorejestracją – projekt

Data: 2026-12-10 · Status: do akceptacji (po sprawdzeniu przez budującego)

## Po co

Dziś każdą osobę trzeba ręcznie wpuścić do biura: admin zakłada konto i hasło, osoba loguje się, generuje klucz
API i wkleja konfigurację hooków do `~/.claude/settings.json`. Dla zespołu ~10 osób to za dużo pracy po obu
stronach, więc mało kto to zrobi. Cel: kolega instaluje plugin Claude Code z firmowego katalogu pluginów,
podaje imię, pod którym ma być widoczny, i od następnej sesji jego agenci pojawiają się w biurze. Admin nic
nie robi.

## Cele

- Instalacja pluginu = jedyna czynność kolegi; jedyne pytanie przy instalacji to imię widoczne w biurze.
- Plugin sam rejestruje się na serwerze przy pierwszej sesji i od tej pory wysyła zdarzenia jak dzisiejsze hooki.
- Oglądanie biura bez zakładania kont: jednorazowy link logowania z Claude Code oraz wspólne konto tylko do podglądu.
- Nowa osoba sama dostaje biurko.

## Poza zakresem

- Zmiana zakresu wysyłanych danych (allowlista zdarzeń i pól zostaje bez zmian, łącznie z `ATO_SEND_TITLE`).
- Logowanie kontem firmowym (SSO/AD).
- Usuwanie dotychczasowej ścieżki ręcznej: konta z hasłem, klucze z profilu i hooki w `settings.json` działają dalej.

## Na kolejną wersję (zapisane, nie w tym zakresie)

- **Biuro rosnące z zespołem:** liczba biurek i przestrzeń dopasowują się do liczby osób z aktywnym pluginem –
  gdy przestaną się mieścić, dochodzą kolejne pokoje. W tej wersji: stałe `ATO_DESK_COUNT` i lista „bez biurka”
  w panelu admina. Żeby nie zamykać drogi: automatyczny przydział biurka trzymać w jednym miejscu serwera
  (jedna funkcja „przydziel biurko”), a numer biurka traktować jako identyfikator miejsca, nie pozycję w siatce.

## Czego nie wolno (anty-cele)

- Obcy z internetu nie może się zarejestrować ani oglądać biura: strona i repozytorium aplikacji są publiczne.
- Żaden sekret (kod zespołu, hasło konta podglądu, klucze) nie trafia do publicznego repozytorium aplikacji ani do jego historii.
- Plugin nie może spowalniać ani blokować pracy w Claude Code: niedostępny serwer = cisza, kod wyjścia 0, jak dziś.
- Prompty, ścieżki, polecenia i treść narzędzi nadal nigdy nie opuszczają komputera.

## Ograniczenia

- Katalog pluginów: istniejące prywatne firmowe repozytorium pluginów (osobny marketplace), dostęp przez
  zwykłe uwierzytelnienie gita. Konwencje tego repozytorium: treści po polsku, podbijanie `version` w
  `plugin.json` przy każdej zmianie, skrypty z testami `Test-*.ps1` uruchamianymi przez `tests/Invoke-AllTests.ps1`
  (to samo robi pipeline), zmiany przez PR do `main`.
- Możliwości pluginów Claude Code (dokumentacja z 2026-12-10):
  - hooki w `hooks/hooks.json` pluginu, ścieżki przez `${CLAUDE_PLUGIN_ROOT}`;
  - `userConfig` w `plugin.json` – pytanie przy instalacji (dialog dla pól wymaganych bez wartości domyślnej), zmiana
    później przez `/plugin` → Configure options; wartości dostępne w hookach jako `CLAUDE_PLUGIN_OPTION_<KLUCZ>`
    lub `${user_config.KLUCZ}` w `args` hooka w formie exec;
  - trwały katalog danych `${CLAUDE_PLUGIN_DATA}` (`~/.claude/plugins/data/<id>/`), przeżywa aktualizacje,
    znika przy odinstalowaniu;
  - polecenia pluginu są w przestrzeni nazw: `/biuro:<nazwa>`;
  - `systemMessage` w JSON-owym wyjściu hooka to komunikat pokazywany użytkownikowi.
- Windows (PowerShell 5.1/7) i Linux/macOS (bash), jak dzisiejsze skrypty.
- Zespół ~10 osób, `ATO_DESK_COUNT` biurek (dziś 12).

## Rozważone podejścia

| Podejście | Za | Przeciw |
|---|---|---|
| **A. Plugin w firmowym repozytorium pluginów – wybrane** | Ochroną jest dostęp do prywatnego repozytorium; kolega nie wpisuje żadnego kodu; repozytorium już działa, ma aktualizacje i CI | Skrypty hooków żyją w dwóch repozytoriach – potrzebny skrypt kopiujący |
| B. Plugin w publicznym repozytorium aplikacji, kod zespołu wpisywany przy instalacji | Jedno źródło hooków | Plugin publiczny; każdy musi znać i wpisać kod – sprzeczne z ochroną przez prywatne repo |
| C. Katalog pluginów serwowany przez samą aplikację | Brak drugiego repozytorium | Adres publiczny → kod zespołu publiczny; odpada |

Wybór użytkownika: A, w istniejącym firmowym repozytorium pluginów jako kolejny plugin obok istniejącego.

## Decyzje użytkownika

1. Samorejestracja bez ręcznego wydawania kluczy; przy instalacji podaje się tylko imię.
2. Ochrona przed obcymi: plugin w prywatnym repozytorium dostępnym tylko dla ludzi z firmy.
3. Oglądanie biura: (1) jednorazowy link logowania z Claude Code **oraz** (3) wspólne konto tylko do podglądu.
4. Dane konta podglądu są stałe i nie będą zmieniane, ale nie w kodzie: zmienne wdrożenia
   `ATO_VIEWER_LOGIN` / `ATO_VIEWER_PASSWORD` (wartości tylko w sekretach wdrożenia, poza gitem).
5. Plugin zakłada i obsługuje **tylko konta bez hasła** („z pluginu”). Konta z hasłem i admini są poza jego zasięgiem.
6. Plugin ma polecenie do zmiany imienia – w przyszłości imieniem może być adres e-mail.

## Projekt

### 1. Serwer (repozytorium aplikacji)

**Kod zespołu.** Nowa zmienna wdrożenia `ATO_ENROLL_CODE`. Pusta = rejestracja wyłączona (endpoint odpowiada 404),
więc istniejące wdrożenia bez tej zmiennej zachowują się jak dziś. Porównanie w czasie stałym.

**Rejestracja: `POST /api/v1/enroll`** (anonimowy, tylko HTTPS jak reszta API, limit rozmiaru treści jak przy
logowaniu, osobny limiter na IP np. 10/min). Treść: `{ "code", "displayName", "machine" }`.
- `displayName` przycięte, 1–40 znaków, jak nazwa wyświetlana konta.
- `machine` to krótka etykieta komputera (nazwa hosta) – tylko nazwa klucza w profilu, żeby osoba z dwoma
  komputerami odróżniła klucze; skrypt ją skraca i może pominąć.
- Zły lub pusty kod → 403 (i liczy się do istniejącego limitera nieudanych prób).
- `displayName` do 100 znaków (miejsce na adres e-mail); limit nazwy wyświetlanej podnoszony do 100 także w
  panelu admina.
- Tożsamość = imię (bez rozróżniania wielkości liter, po przycięciu), ale **tylko wśród kont z pluginu**
  (nowa kolumna `IsPluginAccount` albo równoważne oznaczenie; konta z pluginu nie mają hasha hasła):
  - brak jakiegokolwiek konta o tym imieniu → nowe konto z pluginu: wygenerowany login (np. `plugin-<id>`,
    nie do logowania hasłem), brak hasła, nie-admin, aktywne;
  - istnieje aktywne konto z pluginu o tym imieniu → dopisanie nowego klucza (druga maszyna tej samej osoby);
  - imię należy do konta z hasłem albo admina → 409 „imię zajęte przez konto z hasłem”; nic nie jest dopinane;
  - konto z pluginu zablokowane → 403.
- Dwie różne osoby o tym samym imieniu w pluginie trafią na to samo konto – świadome ryzyko, opisane w README.
- Odpowiedź 201: `{ "key": "ato_…", "displayName", "desk": <numer|null> }`. Klucz pokazany tylko raz, w bazie
  tylko skrót (jak dziś).
- Ryzyko świadome: każdy, kto zna kod (czyli ma dostęp do repo pluginów), może podać imię istniejącego konta
  z pluginu i dostać do niego klucz – może wtedy pokazywać fałszywą obecność tej osoby i zalogować się linkiem
  na jej konto (bez uprawnień admina; widzi tylko biuro i jej klucze). Konta z hasłem i admini są nieosiągalni.
  Admin widzi klucze z nazwą maszyny.
- **Unieważnienie klucza** tylko wymusza ponowną rejestrację (plugin sam dostanie nowy klucz). Realnie odcina
  osobę **blokada konta**. Panel admina i README mówią to wprost.

**Zmiana imienia: `PUT /api/v1/me/name`** z `Authorization: Bearer <klucz>`, treść `{ "displayName" }`.
- Tylko dla kont z pluginu; zmienia nazwę wyświetlaną konta w miejscu (biurko, klucze i sesje zostają),
  delta `userUpdated` do klientów.
- Nowe imię zajęte przez konto z hasłem/admina albo przez inne konto z pluginu → 409 (bez scalania kont).
- Walidacja jak przy rejestracji (1–100 znaków).

**Biurko z automatu.** Nowe konto dostaje najniższy wolny numer biurka. Brak wolnego → bez biurka (nie widać go
na scenie) i trafia na listę w panelu admina („bez biurka”). Admin nadal przesuwa, blokuje i zmienia imię.

**Jednorazowy link logowania.**
- `POST /api/v1/login-link` z nagłówkiem `Authorization: Bearer <klucz>` (klucz z pluginu) → `{ "url" }`.
- Link tylko dla kont z pluginu; nigdy nie daje roli admina (konto z pluginu nie może być adminem – admin
  nie może nadać tej roli kontu bez hasła).
- Link: `<ATO_PUBLIC_URL>/login/link#<token>` – token w fragmencie adresu (nie trafia do logów serwera ani
  nagłówka Referer). Token losowy, ważny 2 minuty, jednorazowy, trzymany w pamięci serwera (restart unieważnia).
- Strona `/login/link` (SPA) wysyła token `POST /api/auth/login-link` → ustawia zwykłe ciasteczko sesji dla
  właściciela klucza i przekierowuje do biura. Nieważny token → komunikat „Link wygasł, wygeneruj nowy w Claude Code”.
- Konto z pluginu po zalogowaniu linkiem ma profil z listą swoich kluczy (może je unieważnić); bez zmiany hasła
  i bez generowania konfiguracji hooków (to robi plugin).

**Konto tylko do podglądu.**
- `ATO_VIEWER_LOGIN` i `ATO_VIEWER_PASSWORD`; obie puste = brak konta podglądu. Dane nie są w bazie: logowanie
  porównuje z konfiguracją, ciasteczko ma rolę „viewer”.
- Viewer widzi biuro na żywo jak zwykły użytkownik (hub i scenę, z imionami, gałęziami i tytułami sesji).
  Brak rekordu w bazie – claimy viewera nie mają identyfikatora użytkownika; miejsca parsujące identyfikator
  muszą to obsłużyć (viewer i tak nie ma dostępu do profilu/admina). Brak profilu, kluczy, panelu admina, zmiany hasła; endpointy profilu
  i admina zwracają 403; w górnym pasku tylko „Biuro”, przełącznik motywu i „Wyloguj”.
- Obowiązuje ten sam limiter nieudanych logowań. Minimalna długość hasła nie dotyczy tego konta (wartość
  ustala wdrożenie). Zmiana wartości w konfiguracji unieważnia sesje viewera (znacznik w ciasteczku z skrótu
  loginu i hasła).

**README aplikacji.** Opis trzech nowych zmiennych i sposobu instalacji przez plugin (bez adresów i nazw firmowych).

### 2. Plugin `biuro` (repozytorium firmowego repozytorium pluginów)

```
plugins/biuro/
  .claude-plugin/plugin.json   # name "biuro", version, description, userConfig
  hooks/hooks.json             # te same zdarzenia co dziś, wywołanie skryptów przez ${CLAUDE_PLUGIN_ROOT}
  scripts/ato-hook.ps1         # kopia z repozytorium aplikacji + rejestracja
  scripts/ato-hook.sh          # kopia z repozytorium aplikacji + rejestracja
  scripts/Test-*.ps1           # testy uruchamiane przez tests/Invoke-AllTests.ps1
  config.json                  # adres serwera i kod zespołu (repo prywatne)
  commands/otworz.md           # /biuro:otworz
  commands/imie.md             # /biuro:imie <nowe imię>
```

- `userConfig`: `display_name` (string, wymagane, bez wartości domyślnej → dialog przy instalacji,
  tytuł „Imię widoczne w biurze”) oraz `send_title` (boolean, domyślnie true, „Wysyłaj tytuł sesji”).
- Adres serwera i kod zespołu w `config.json` pluginu (nie w `userConfig`) – kolega nic poza imieniem nie wpisuje.
- Hooki zarejestrowane dla zdarzeń: SessionStart, SessionEnd, UserPromptSubmit, PreToolUse, PostToolUse,
  PostToolUseFailure, SubagentStart, SubagentStop, Stop, Notification, PermissionRequest; krótki `timeout`,
  błąd hooka nie blokuje (`onFailure: "continue"` tam, gdzie dotyczy). Windows: `powershell.exe -NoProfile
  -ExecutionPolicy Bypass -File …/ato-hook.ps1` w formie exec; Unix: `bash …/ato-hook.sh`. Wybór platformy –
  do ustalenia przez budującego tak, by na każdej działał dokładnie jeden wariant.
- **Rejestracja w skrypcie:** brak pliku klucza w `${CLAUDE_PLUGIN_DATA}` → wywołanie `/api/v1/enroll`
  (tylko przy SessionStart, żeby nie opóźniać narzędzi), zapis klucza do `${CLAUDE_PLUGIN_DATA}/klucz`
  (uprawnienia tylko dla użytkownika tam, gdzie się da), komunikat `systemMessage` „Zarejestrowano w biurze
  jako <imię>”. Błąd rejestracji → jeden `systemMessage` z powodem („zły kod zespołu – zaktualizuj plugin”,
  „konto zablokowane”), bez blokowania sesji; kolejna próba przy następnej sesji. Odpowiedź 401 na zdarzenie
  (klucz unieważniony) → usunięcie pliku klucza, ponowna rejestracja przy następnym SessionStart.
- Plugin pamięta w `${CLAUDE_PLUGIN_DATA}` imię, pod którym jest zarejestrowany. `display_name` z `userConfig`
  służy tylko do pierwszej rejestracji.
- **`/biuro:imie <nowe imię>`** wywołuje `PUT /api/v1/me/name`; po sukcesie zapisuje nowe imię lokalnie i próbuje
  zaktualizować `display_name` pluginu (`claude plugin configure --values-stdin`, jeśli dostępne; inaczej
  podpowiada zmianę w `/plugin`), żeby kolejna instalacja na innym komputerze użyła nowego imienia. Błąd 409 →
  komunikat „imię zajęte”.
- **Ręczne hooki razem z pluginem:** gdy w środowisku hooka są ustawione `ATO_URL`/`ATO_KEY` (konfiguracja ręczna
  z `settings.json`), skrypt uruchomiony z pluginu kończy się bez wysyłania – zdarzenia nie idą podwójnie.
  Pierwszeństwo ma konfiguracja ręczna. README pluginu to opisuje.
- Skrypty dziś nie czytają statusu odpowiedzi – obsługa odpowiedzi rejestracji i 401 to realna zmiana obu
  skryptów (nadal w budżecie ≤5 s).
- Wszystkie dotychczasowe gwarancje skryptów zostają: allowlista pól, ≤5 s, kod wyjścia 0, klucz tylko po HTTPS,
  brak przekierowań, git z limitem czasu.
- **`/biuro:otworz`:** polecenie uruchamia skrypt, który prosi o link (`/api/v1/login-link`) i otwiera go w
  domyślnej przeglądarce (`Start-Process` / `xdg-open` / `open`); skrypt wypisuje tylko „Otworzyłem biuro
  w przeglądarce” (link nie jest wypisywany; wyjście skryptu technicznie trafia do kontekstu, więc nie może
  zawierać linku). Mechanizm wywołania (np. wstawka `!` w treści polecenia albo instrukcja dla modelu) i wariant
  dla Windows – do ustalenia przez budującego. Bez klucza → podpowiedź, by zacząć nową sesję (rejestracja).
- **Synchronizacja skryptów:** w repozytorium aplikacji skrypt (np. `tools/Sync-PluginHooks.ps1`), który kopiuje
  `hooks/ato-hook.*` do wskazanego klonu firmowego repozytorium pluginów i przypomina o podbiciu wersji. Logika rejestracji żyje
  w skryptach aplikacji (aktywna tylko, gdy ustawiono zmienne pluginu), żeby kopia była 1:1.
- README repozytorium firmowego repozytorium pluginów: sekcja o pluginie `biuro` (instalacja, imię, `/biuro:otworz`, co jest
  wysyłane, jak wyłączyć tytuł, jak odinstalować).

### 3. Wdrożenie

`ATO_ENROLL_CODE` (wygenerowany losowo) oraz `ATO_VIEWER_LOGIN` / `ATO_VIEWER_PASSWORD` w sekretach stacku;
ten sam kod w `config.json` pluginu. Kolejność: najpierw serwer, potem PR z pluginem do firmowego repozytorium pluginów.

## Testy i weryfikacja

- Serwer: testy rejestracji (zły/pusty kod, wyłączona rejestracja, nowe konto + biurko, drugie urządzenie,
  zablokowane konto, brak wolnych biurek, limit, kolizja z kontem z hasłem i z adminem → 409), zmiany imienia
  (konto z pluginu, kolizje, konto z hasłem → 403/409), linku dla konta z hasłem (odmowa), linku (jednorazowość, wygaśnięcie, fragment), viewera
  (logowanie, 403 poza biurem, zmiana konfiguracji unieważnia sesję).
- Skrypty: testy rejestracji przy SessionStart, ponownej rejestracji po 401, braku sieci (kod 0, ≤5 s), zmiany imienia.
- Plugin: `tests/Invoke-AllTests.ps1` w firmowego repozytorium pluginów przechodzi; próba `claude --plugin-dir ./plugins/biuro`
  na prawdziwym Claude Code przeciw wdrożonemu serwerowi (rejestracja, zdarzenia, `/biuro:otworz`).

## Zostawione budującemu

Nazwy plików i endpointów (poza ustalonymi wyżej), dokładny wygląd strony `/login/link` i oznaczenie konta
viewer w UI, sposób wyboru wariantu skryptu per platforma w `hooks.json`, format pliku klucza, limity liczbowe
(poza podanymi), testy szczegółowe.
