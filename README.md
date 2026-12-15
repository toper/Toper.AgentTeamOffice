<div align="center">

# 🏢 Toper.AgentTeamOffice

**Wspólne, izometryczne biuro, w którym widać na żywo, nad czym pracuje cały zespół i co robią jego agenci Claude Code.**

<img src="docs/assets/office-scene.png" alt="Izometryczny widok biura w ciemnym motywie: dwanaście białych biurek z roślinami, jedenaście ma właścicieli, a tabliczki z imionami są przyklejone do bocznych desek biurek (Jarek K., Łukasz W., Paweł K., Arkadiusz G., Piotr K., Paweł M., Krzysztof G., Patrycja J., Damian T., Artur V., Rafał T.). Większość osób pisze przy komputerze, Paweł K. i Patrycja J. przeglądają regały z książkami, Piotr K. i Damian T. myślą z dymkiem z wielokropkiem, Arkadiusz G. podnosi rękę i czeka na zgodę z pomarańczowym pytajnikiem, obok Jarka stoją jego dwaj subagenci, wyglądający tak samo jak on, a na tylnej ścianie nad szafkami jest logo Pirios" width="800">

<sub><i>Widok biura w ciemnym motywie (zrzut z aplikacji na danych testowych)</i></sub>

<br>

![Status](https://img.shields.io/badge/status-działa_(13%2F13)-22c55e?style=flat-square)
![.NET](https://img.shields.io/badge/.NET-10-512BD4?style=flat-square&logo=dotnet&logoColor=white)
![Vue](https://img.shields.io/badge/Vue-3-42b883?style=flat-square&logo=vuedotjs&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-izometria-000000?style=flat-square&logo=threedotjs&logoColor=white)
![SignalR](https://img.shields.io/badge/SignalR-na_%C5%BCywo-0078D4?style=flat-square)
![Docker](https://img.shields.io/badge/Docker-jeden_kontener-2496ED?style=flat-square&logo=docker&logoColor=white)

[Jak to działa](#-jak-to-działa) •
[Prywatność](#-prywatność-przede-wszystkim) •
[Architektura](#-architektura) •
[Wdrożenie](#-wdrożenie) •
[Plan prac](#-plan-prac) •
[Dokumentacja](#-dokumentacja)

</div>

---

## ✨ O co chodzi

Każdy w zespole pracuje z Claude Code i każdy ma swoich agentów i subagentów. Toper.AgentTeamOffice zbiera to w **jednym biurze w przeglądarce**:

- 🪑 **Każdy ma swoje biurko** z tabliczką z imieniem na bocznej desce (do przeczytania po przybliżeniu). Puste biurko oznacza, że tej osoby dziś nie ma.
- 🏗️ **Biuro rośnie razem z zespołem:** na starcie ma 4 pary biurek, a gdy wszystkie są zajęte, kolejna osoba dostaje biurko w nowej parze i biuro dobudowuje się u wszystkich na żywo. Nad postaciami widać tylko imiona (u subagentów: typ agenta).
- 🧑‍💻 **Realistyczna postać na krążku w kolorze danej osoby** pokazuje, co w tej chwili robi jej Claude Code: pisze, chodzi do regałów i czyta, myśli, czeka na zgodę z podniesioną ręką albo odpoczywa rozsiadła na krześle.
- 👤 **Każdy wybiera swoją postać** w „Mój profil” spośród 30 (15 kobiet, 15 mężczyzn, stroje biurowe i codzienne); admin może ją zmienić w panelu. Zmianę od razu widać u wszystkich. Kto nie wybrał, ma postać domyślną (mężczyzna w białej koszuli).
- 🧑‍🤝‍🧑 **Subagenci pojawiają się jako mniejsze klony postaci swojego właściciela** (nad głową typ, np. „Explore”) na łuku za krzesłem, chodzą do biblioteczki i wracają.
- 🤫 **Nie widać, nad czym kto pracuje:** katalogu, gałęzi ani tytułu sesji serwer nie zapisuje i nikomu nie pokazuje.
- 💬 **Czat dla oglądających** po prawej stronie biura: każdy zalogowany (także wspólne konto podglądu – z własnym podpisem, oznaczony jako „gość”) może coś napisać, inni widzą to na żywo; serwer trzyma w pamięci ostatnie 100 wiadomości (znikają po restarcie), limit 500 znaków i 1 wiadomość na sekundę na osobę, panel można zwinąć.
- 🌗 **Ciemny i jasny motyw** (domyślnie ciemny, przełącznik w górnym pasku, wybór zapamiętany w przeglądarce), krój Plus Jakarta Sans dołączony do aplikacji.
- 🔖 **Wersja builda w stopce** (np. „Pirios · wersja 2026.12.10-1432”: data i godzina budowania).
- 🔒 **Promptów nie widać.** Nigdy nie opuszczają komputera członka zespołu.

Aplikację hostujesz u siebie, w jednym kontenerze Docker pod własną domeną. Koledzy podpinają swoje Claude Code jednym wpisem w `settings.json`.

## 🎭 Co widać w biurze

| | Postać… | Kiedy |
|:-:|---|---|
| ⌨️ | **siedzi przy komputerze i pisze** | agent edytuje pliki, uruchamia komendy (`Edit`, `Write`, `Bash`, …) |
| 📚 | **idzie do biblioteczki i czyta** | agent czyta i szuka (`Read`, `Grep`, `Glob`, …) |
| 📞 | **rozmawia przez telefon** | agent szuka w internecie (`WebSearch`, `WebFetch`) |
| 📱 | **pisze na telefonie** | agent korzysta z narzędzia MCP (`mcp__*`) |
| 💭 | **siedzi z rękami na biurku i myśli** | model pracuje między wywołaniami narzędzi |
| 🗣️ | **rozmawia, a nowa osoba obok słucha** | agent uruchomił subagenta i przekazuje mu zadanie |
| 📄 | **porządkuje papiery na biurku** | trwa kompaktowanie kontekstu |
| ❗ | **ma przez chwilę czerwony dymek „!”** | wywołanie narzędzia się nie powiodło |
| 🙌 | **unosi ręce z radości** | zadanie z listy ukończone |
| ✋ | **podnosi rękę** | agent czeka na zgodę użytkownika |
| 😌 | **rozsiada się wygodnie na krześle, monitor przygaszony** | tura zakończona, agent czeka na kolejne polecenie (najpierw zielony dymek „✓”) |
| ☕ | **idzie do kącika na kawę, później ziewa** | dłuższa bezczynność |
| 💤 | **rozkłada ręce, potem dymek „zzz”** | turę przerwał błąd API albo limit |
| 🚪 | **wchodzi / wychodzi drzwiami** | sesja się zaczyna / kończy (albo wygasa po dłuższej ciszy) |

Kilka równoległych sesji jednej osoby to pomocnicy przy jej biurku. Przy biurku widać do 5 subagentów, resztę jako odznakę `+N`.

## ⚙️ Jak to działa

```mermaid
sequenceDiagram
    autonumber
    participant CC as Claude Code<br/>(komputer kolegi)
    participant H as ato-hook<br/>(skrypt async)
    participant S as Toper.AgentTeamOffice<br/>(Docker)
    participant B as Przeglądarki zespołu

    CC->>H: zdarzenie hooka (JSON na stdin)
    Note over H: allowlista pól:<br/>bez promptu, bez ścieżek,<br/>bez komend
    H-)S: POST /api/v1/events<br/>Bearer ato_…
    S->>S: silnik stanu w pamięci<br/>(osoba → sesja → subagent)
    S-)B: SignalR: delta stanu
    B->>B: postać idzie do biblioteczki 📚
```

1. Każdy członek zespołu dostaje od admina **konto** (login i hasło do strony) i generuje sobie **klucz** dla hooków.
2. Wkleja do `~/.claude/settings.json` gotowy fragment konfiguracji ze strony „Mój profil”.
3. Hook działa **asynchronicznie**, więc nigdy nie spowalnia Claude Code, nawet gdy serwer jest wyłączony.
4. Serwer zamienia zdarzenia na stany postaci i rozsyła je na żywo do wszystkich zalogowanych.

## 🔒 Prywatność przede wszystkim

Skrypt hooka **buduje wiadomość od zera z listy dozwolonych pól** i nie usuwa niczego z oryginału. Dzięki temu nowe pola, które Claude Code może kiedyś dodać, i tak nie wyjdą z komputera.

<table>
<tr><th>✅ Wysyłane</th><th>❌ Nigdy niewysyłane</th></tr>
<tr><td>

- typ zdarzenia
- identyfikator sesji i subagenta, typ subagenta
- **nazwa** narzędzia (np. `Grep`)
- **ostatni człon** katalogu (np. `api`)
- gałąź gita
- tytuł sesji nadany przez Claude Code (może streszczać pierwszy prompt; `ATO_SEND_TITLE=0` go wyłącza)

</td><td>

- treść promptów i odpowiedzi
- argumenty narzędzi (`tool_input`) i ich wyniki
- pełne ścieżki plików
- komendy shella
- treść kodu
- ścieżka do transkryptu

</td></tr>
</table>

Katalog, gałąź i tytuł sesji skrypt nadal wysyła, ale serwer je od razu odrzuca: nie zapamiętuje ich i nie przekazuje do przeglądarek.

Kto nie chce wysyłać tytułu sesji, dopisuje w `env` w `~/.claude/settings.json` zmienną `"ATO_SEND_TITLE": "0"` (domyślnie nieustawiona, czyli tytuł jest wysyłany; serwer jej nie generuje).

Do tego: tylko HTTPS (skrypt hooka nie wyśle klucza zwykłym HTTP do innego hosta niż `localhost` / `127.0.0.1` / `::1`), klucze i hasła przechowywane wyłącznie jako hashe, cała strona za logowaniem, zmiana lub reset hasła kończy pozostałe sesje, limity prób logowania i zapytań.

## 🏗️ Architektura

```mermaid
flowchart LR
    subgraph Z[Komputery zespołu]
        A1[Claude Code + ato-hook]
        A2[Claude Code + ato-hook]
        A3[Claude Code + ato-hook]
    end

    subgraph H[Host z Portainerem]
        N[nginx<br/>TLS + WebSocket]
        subgraph C[Kontener Toper.AgentTeamOffice]
            I[Ingest API]
            E[Silnik stanu<br/>w pamięci]
            G[SignalR hub]
            W[Vue 3 + Three.js<br/>wwwroot]
            D[(SQLite<br/>konta, klucze, biurka)]
        end
    end

    U[👀 Zespół w przeglądarce]

    A1 & A2 & A3 -->|HTTPS POST| N --> I --> E --> G
    N --> W
    I -.-> D
    G -->|na żywo| U
    W --> U
```

| Warstwa | Technologia |
|---|---|
| Serwer | ASP.NET Core 10 (Minimal API), SignalR, EF Core + SQLite |
| Biuro | Vue 3, Three.js (kamera ortograficzna = izometria), meble low-poly [Kenney](https://kenney.nl) (CC0), postacie [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) (MIT) |
| Hook | PowerShell 5.1+ (Windows) / bash + curl + jq lub python3 (macOS, Linux) |
| Wdrożenie | jeden obraz Docker, stack w Portainerze, nginx jako reverse proxy |

## 🚀 Wdrożenie

Aplikacja to jeden kontener (ASP.NET Core + zbudowany frontend, dane w SQLite na wolumenie `/data`). Przed nią stoi reverse proxy z TLS, bo serwer **odrzuca ingest po zwykłym HTTP** (klucze API nie mogą iść otwartym tekstem).

### Stack w Portainerze (obraz budowany na hoście)

1. W Portainerze: **Stacks → Add stack → Repository**. Podaj adres repozytorium, gałąź i *Compose path* `deploy/docker-compose.yml`.
2. W **Environment variables** ustaw:

   | Zmienna | Znaczenie | Domyślnie |
   |---|---|---|
   | `ATO_ADMIN_LOGIN` | login pierwszego admina (**wymagane**) | – |
   | `ATO_ADMIN_PASSWORD` | hasło pierwszego admina, min. 10 znaków (**wymagane**) | – |
   | `ATO_PUBLIC_URL` | publiczny adres https biura, np. `https://biuro.example.com`; trafia do konfiguracji hooków | – (**wymagane**) |
   | `ATO_KNOWN_PROXIES` | adresy IP lub sieci CIDR reverse proxy, po przecinku (patrz niżej) | puste (tylko loopback) |
   | `ATO_HOST_PORT` | port hosta, na który mapowany jest port 8080 kontenera | `8086` |
   | `ATO_IMAGE` | nazwa i tag obrazu (pozwala przypiąć wersję zbudowaną na hoście) | `agent-team-office:latest` |
   | `ATO_ACTIVE_TIMEOUT_MINUTES` | po tylu minutach bez zdarzeń pracująca postać przechodzi w spoczynek | `10` |
   | `ATO_IDLE_TIMEOUT_MINUTES` | po tylu minutach bez zdarzeń sesja w spoczynku znika z biura | `30` |
   | `ATO_SUBAGENT_TIMEOUT_MINUTES` | po tylu minutach bez zdarzeń subagent znika z biura | `10` |
   | `ATO_INGEST_PER_KEY_PER_SECOND` | limit zdarzeń na sekundę na klucz API (chwilowo do 2×) | `20` |
   | `ATO_ENROLL_CODE` | kod zespołu dla pluginu Claude Code (samorejestracja `POST /api/v1/enroll`); losowy, długi, trzymany tylko w sekretach wdrożenia (nie w repozytorium); pusty = rejestracja wyłączona (404) | puste |
   | `ATO_VIEWER_LOGIN` | login wspólnego konta tylko do podglądu (widzi wyłącznie biuro na żywo, bez profilu i panelu admina; nie ma rekordu w bazie); obie zmienne puste = brak konta podglądu, ustawiona tylko jedna = brak konta (z ostrzeżeniem w logu); wartości tylko w sekretach wdrożenia; login nie może być loginem istniejącego konta – zasłoniłby je (logowanie tym loginem trafia zawsze do konta podglądu) | puste |
   | `ATO_VIEWER_PASSWORD` | hasło konta tylko do podglądu (bez minimalnej długości); zmiana loginu lub hasła wylogowuje zalogowanych viewerów | puste |
   | `ATO_DATA_DIR` | katalog danych (baza SQLite, klucze ciasteczek `dp-keys/`); dla `docker run` / poza Dockerem, compose go nie przekazuje i montuje wolumen w `/data` | `/data` |

   Liczby muszą być większe od zera: zero lub liczba ujemna oznacza wartość domyślną (z ostrzeżeniem w logu). Hasło `ATO_ADMIN_PASSWORD` jest sprawdzane tylko przy zakładaniu pierwszego admina: za krótkie zatrzymuje start z czytelnym błędem, a przy istniejącej bazie nie ma znaczenia.

   **Ryzyko samorejestracji (`ATO_ENROLL_CODE`).** Konto z pluginu rozpoznawane jest wyłącznie po imieniu (bez rozróżniania wielkości liter i nadmiarowych spacji), więc dwie osoby o tym samym imieniu trafią na jedno konto. Każdy, kto zna kod zespołu, może podać imię istniejącego konta z pluginu i dostać do niego klucz (konta z hasłem i admini są nieosiągalni: takie imię daje 409). Unieważnienie klucza konta z pluginu tylko wymusza ponowną rejestrację – plugin sam dostanie nowy klucz. Żeby odciąć osobę, zablokuj jej konto (odznacz „Aktywny” w panelu admina). Nowe konto dostaje najniższe wolne biurko; gdy wolnych brak, biuro dobudowuje kolejną parę biurek.

3. **Deploy the stack.** Portainer zbuduje obraz `agent-team-office:latest` z `deploy/Dockerfile` i uruchomi usługę z `restart: unless-stopped` oraz wolumenem `agent-team-office-data`. Stan zdrowia widać w Portainerze (healthcheck na `/healthz`).
4. **Najpierw ustaw poprawnie `ATO_KNOWN_PROXIES`** (sekcja niżej) i sprawdź `curl` z tej sekcji: bez tego API odrzuca żądania z proxy. Potem wejdź na adres biura i zaloguj się kontem z `ATO_ADMIN_LOGIN` / `ATO_ADMIN_PASSWORD`. Konto admina powstaje przy pierwszym starcie; zmiana tych zmiennych później **nie** zmienia istniejącego konta. Hasło zmienisz w „Mój profil”. W panelu „Admin” dodaj konta kolegom i przypisz im biurka.

Bez Portainera: `docker compose -f deploy/docker-compose.yml up -d --build` (zmienne w pliku `.env` obok pliku compose, nie commituj go) albo ręcznie:

```bash
docker build -f deploy/Dockerfile -t agent-team-office:latest .
docker run -d --name agent-team-office --restart unless-stopped   -p 8086:8080 -v agent-team-office-data:/data   -e ATO_PUBLIC_URL=https://biuro.example.com   -e ATO_KNOWN_PROXIES=<IP-NPM>   --env-file ato.env   agent-team-office:latest
```

gdzie `ato.env` (nie commituj go) zawiera `ATO_ADMIN_LOGIN=...` i `ATO_ADMIN_PASSWORD=...` (można je też podać przez `-e`).

### Reverse proxy: Nginx Proxy Manager

Dla domeny `biuro.example.com` i hosta ze stackiem `<IP-hosta>`:

1. **Proxy Hosts → Add Proxy Host**: *Domain Names* `biuro.example.com`, *Scheme* `http`, *Forward Hostname / IP* `<IP-hosta>`, *Forward Port* `8086`.
2. Włącz **Websockets Support** (SignalR) i **Block Common Exploits**.
3. Zakładka **SSL**: certyfikat Let's Encrypt, **Force SSL**, HTTP/2. **Nie włączaj HSTS w NPM**: nagłówek `Strict-Transport-Security` wysyła już sama aplikacja, a duplikat jest zbędny.
4. Zakładka **Advanced**, **wyłącznie**:

   ```nginx
   proxy_read_timeout 3600s;
   ```

   > ⚠️ Nie dopisuj tu `proxy_http_version`, `Upgrade`, `Connection`, `Host` ani `X-Forwarded-*`. NPM ustawia je sam, a duplikaty powodują błąd konfiguracji nginx.

5. Ustaw `ATO_KNOWN_PROXIES` na adres IP maszyny z NPM (patrz niżej).

### `ATO_KNOWN_PROXIES`: skąd serwer wie, że jest za HTTPS

TLS kończy się na proxy, więc do kontenera przychodzi zwykły HTTP z nagłówkami `X-Forwarded-For` i `X-Forwarded-Proto`. Serwer wierzy im **tylko** od adresów z `ATO_KNOWN_PROXIES` (adresy IP i/lub sieci CIDR, po przecinku). Poza trybem Development aplikacja odrzuca po zwykłym HTTP całe API, SignalR i `/hooks` (`400 HTTPS wymagany`; `/healthz` i pliki statyczne działają). **Bez poprawnego `ATO_KNOWN_PROXIES` za proxy nie zadziała więc ani logowanie, ani ingest, ani strona biura po załadowaniu**, a limity per IP widziałyby tylko adres proxy.

**Zalecenie: wpisz jeden adres IP maszyny z NPM**, np. `ATO_KNOWN_PROXIES=<IP-NPM>`. Przy domyślnym przekierowaniu portów Dockera (iptables DNAT) kontener zwykle widzi prawdziwy adres źródłowy klientów z sieci LAN, czyli adres maszyny z NPM. Zweryfikuj to zaraz po wdrożeniu: `curl -i -X POST https://biuro.example.com/api/v1/events`. Odpowiedź `401` (brak klucza) oznacza, że proxy jest zaufane, a `400 HTTPS wymagany`, że kontener widzi inny adres niż wpisany (strona logowania też nie będzie działać). Wtedy sprawdź, jaki adres widzi kontener: `tcpdump -ni any port 8086` na hoście ze stackiem pokaże źródłowy IP żądania przychodzącego z NPM (jeśli to adres bramy Dockera, patrz ostrzeżenie niżej).

> ⚠️ **Nie wpisuj bramy ani podsieci mostka Dockera** (`172.17.0.1`, `172.18.0.0/16`), chyba że port `8086` jest zablokowany firewallem dla wszystkich poza maszyną z NPM. Port jest opublikowany w całej sieci LAN: jeśli kontener widzi NPM pod adresem bramy, to widzi tak samo każdego klienta z LAN, a zaufanie bramie pozwala dowolnemu z nich podrobić `X-Forwarded-For` i `X-Forwarded-Proto` (obejście limitów per IP i wymogu HTTPS).

Ograniczenie portu do NPM na hoście z Dockerem (reguły w łańcuchu `DOCKER-USER`, uruchom jako root; adresy dostosuj; reguły znikają po restarcie, utrwal je np. przez `iptables-persistent`):

```bash
# <IP-NPM> = adres maszyny z NPM, 8086 = ATO_HOST_PORT. Filtrujemy tylko NOWE połączenia na oryginalny port (conntrack), żeby nie odrzucić odpowiedzi kontenera.
# Reguła RETURN wstawiona później ląduje wyżej, więc działa przed DROP.
iptables -I DOCKER-USER -p tcp -m conntrack --ctstate NEW --ctorigdstport 8086 ! -s <IP-NPM> -j DROP
iptables -I DOCKER-USER -s 127.0.0.1 -j RETURN   # opcjonalnie: lokalne testy na hoście
```

Dopiero po takiej regule możesz bezpiecznie zaufać podsieci mostka w `ATO_KNOWN_PROXIES`.

### Zwykły nginx

Gotowy przykład (przekierowanie 80 → 443, WebSocket dla `/hubs/`, limit 64 kB dla ingestu) jest w [`deploy/nginx/agent-team-office.conf`](deploy/nginx/agent-team-office.conf). Kontener musi być w tej samej sieci Dockera co nginx, a `ATO_KNOWN_PROXIES` ustawiasz na adres lub sieć nginx.

### Kopia zapasowa i aktualizacja

- Cały stan (konta, hashe kluczy, ustawienia biurek) to baza SQLite `agentteamoffice.db` (plus pliki `agentteamoffice.db-wal` i `agentteamoffice.db-shm`, jeśli istnieją) w wolumenie `agent-team-office-data` (w kontenerze `/data`). **Kopia:** zatrzymaj kontener (w Portainerze Stop albo `docker stop agent-team-office`), a potem skopiuj cały zestaw `agentteamoffice.db*`:
  `docker run --rm -v agent-team-office-data:/data -v "$PWD":/backup alpine sh -c 'cp /data/agentteamoffice.db* /backup/'`
  i uruchom kontener ponownie. Bez zatrzymywania użyj kopii spójnej: `sqlite3 /data/agentteamoffice.db ".backup /backup/agentteamoffice.db"` (w kontenerze nie ma `sqlite3`, uruchom go w osobnym kontenerze z zamontowanym wolumenem).
- **Przywracanie:** zatrzymaj kontener, usuń z wolumenu stare `agentteamoffice.db*` i wgraj kopię (`cp` zestawu `agentteamoffice.db*` z powrotem do `/data` przez tymczasowy kontener jak wyżej; po `.backup` wystarczy sam plik `.db`), po czym uruchom kontener.
- W tym samym wolumenie, w katalogu `dp-keys/`, leżą klucze podpisujące ciasteczka logowania: dzięki nim redeploy nie wylogowuje użytkowników. Kopiuj je razem z bazą (bez nich po przywróceniu każdy zaloguje się raz jeszcze).
- Stan biura na żywo (kto gdzie siedzi) jest w pamięci i nie jest zapisywany: po restarcie biuro wypełnia się od nowych zdarzeń.
- Aktualizacja: w Portainerze **Pull and redeploy** z przebudowaniem obrazu (w pliku compose celowo nie ma `pull_policy: build`, żeby dało się wdrożyć też gotowy, lokalnie zbudowany tag). Wolumen zostaje. Nasze wdrożenie buduje obraz na hoście przez API Portainera z tagiem wersji; tag wskazuje się zmienną `ATO_IMAGE` (domyślnie `agent-team-office:latest`).

## 🧑‍💻 Instrukcja dla członka zespołu

1. Dostań od admina **login i hasło** i zaloguj się na stronie biura.
2. Wejdź w **Mój profil**, utwórz **klucz** (pokazany jest tylko raz) i wybierz system (Windows albo macOS/Linux). Strona wygeneruje fragment `settings.json` i link do skryptu hooka.
3. Pobierz skrypt (`ato-hook.ps1` albo `ato-hook.sh`) do `~/.claude/hooks/` (Windows: `C:\Users\<UŻYTKOWNIK>\.claude\hooks\`). Wersja bash wymaga `curl` oraz `jq` albo `python3`.
4. Scal wygenerowany fragment z `~/.claude/settings.json`: wpisy z `env` (adres i klucz) oraz `hooks` dopisz do istniejących, nie usuwając własnych hooków. Na Windowsie zamień `<UŻYTKOWNIK>` na nazwę swojego konta.
5. **Uruchom ponownie Claude Code.** Po pierwszej akcji agenta Twoja postać pojawi się przy biurku.

Hook działa asynchronicznie i milczy przy błędach, więc wyłączony serwer nie spowalnia Claude Code. Klucz możesz w każdej chwili unieważnić w „Mój profil”.

Co dokładnie jest wysyłane, a co nie: sekcja [Prywatność](#-prywatność-przede-wszystkim). Skrypt wysyła wyłącznie pola z listy dozwolonych (typ zdarzenia, identyfikatory sesji i subagenta, typ subagenta, nazwa narzędzia, ostatni człon katalogu, gałąź, tytuł sesji) i nic poza nią. Tytuł sesji nadaje Claude Code i może on streszczać pierwszy prompt: żeby go nie wysyłać, dopisz w `env` zmienną `"ATO_SEND_TITLE": "0"`.

### Instalacja przez plugin `biuro`

Zamiast kroków powyżej możesz zainstalować plugin `biuro` z firmowego katalogu pluginów Claude Code (adres katalogu dostaniesz od admina). Konto, klucz i hooki plugin zakłada sam.

1. Dodaj firmowy katalog pluginów i zainstaluj z niego plugin `biuro` (`/plugin`). Przy instalacji Claude Code zapyta o **imię widoczne w biurze**.
2. Zacznij nową sesję Claude Code. Przy pierwszym starcie plugin rejestruje Cię w biurze i pokazuje komunikat „Zarejestrowano w biurze jako <imię>”. Jeśli rejestracja się nie uda (np. zły kod zespołu albo zablokowane konto), zobaczysz powód. Gdy serwer nie odpowiada, plugin milczy i próbuje przy kolejnej sesji.
3. **`/biuro:otworz`** otwiera biuro w przeglądarce, od razu zalogowane na Twoje konto (jednorazowy link, nie pojawia się w rozmowie).
4. **`/biuro:imie <nowe imię>`** zmienia imię w biurze. Biurko, klucz i sesje zostają.

- Tytuł sesji wyłączysz w opcjach pluginu (`/plugin` → `biuro` → Configure options → „Wysyłaj tytuł sesji”).
- Jeśli masz też ręczną konfigurację (`ATO_URL` / `ATO_KEY` w `settings.json`), ma ona pierwszeństwo: plugin niczego nie wysyła i nie musisz jej usuwać, ale zdarzenia idą ręczną ścieżką, na Twoje dotychczasowe konto.
- Odinstalowanie pluginu usuwa klucz z Twojego komputera. Konto w biurze zostaje, a admin może je zablokować.

**Dla utrzymującego:** plugin zawiera kopie skryptów z `hooks/`. Po każdej zmianie w `hooks/` uruchom `tools/Sync-PluginHooks.ps1 -PluginRepo <ścieżka do klonu firmowego repozytorium pluginów>`. Skrypt kopiuje oba pliki bajt w bajt do `plugins/biuro/scripts` i przypomina o podbiciu `version` w `plugins/biuro/.claude-plugin/plugin.json`.

## 🔬 Zweryfikowane pola

Sprawdzone 2026-12-10 na żywym Claude Code 2.1 (Windows 11) przeciw wdrożonej instancji za Nginx Proxy Managerem: osobny proces `claude -p` z konfiguracją z „Mój profil”, subagent Explore, odczyty, wyszukiwanie, edycja pliku i komenda w Bash.

| Pytanie | Wynik |
|---|---|
| (a) Jaką powłoką Claude Code na Windows uruchamia komendy hooków; czy `powershell.exe ... -File "C:/..."` działa | Działa: komenda z konfiguracji uruchamia `ato-hook.ps1`, zdarzenia docierają do serwera. |
| (b) Czy `session_title` przychodzi w `UserPromptSubmit` (brak = pusty tytuł) | W trybie `claude -p` nie przychodzi. Serwer i tak odrzuca tytuł. Sesja interaktywna: do potwierdzenia. Tytuł nadaje Claude Code i może on streszczać pierwszy prompt (sam prompt nie jest wysyłany); `ATO_SEND_TITLE=0` wyłącza wysyłanie tytułu. |
| (c) Czy `agent_id` i `agent_type` są w `PreToolUse` subagenta | Tak: subagent pojawia się jako „Imię · Explore”, jego narzędzia zmieniają jego stan (Glob/Grep → biblioteka, Bash → komputer), `SubagentStop` go usuwa. |
| (d) Jakie wartości przyjmuje `notification_type` | Nie wystąpiło w teście (`claude -p` nie pyta o zgodę); obsługiwane `permission_prompt` i `idle_prompt`. |
| (e) Czas startu `ato-hook.ps1` i opóźnienie do zmiany stanu postaci | Start skryptu ok. 0,3 s; delta na żywo ok. 1–2 s po zdarzeniu. Odczyty trwają ok. 0,1 s, dlatego frontend wygładza krótkie wizyty w bibliotece. |

Uwaga: w trybie `claude -p` zdarzenie `Stop` nie zdążyło dotrzeć przed zakończeniem procesu (sesja znika po `SessionEnd`); w sesji interaktywnej `Stop` przychodzi po każdej turze.

## 🗺️ Plan prac

Gotowe: **serwer, skrypty hooka i aplikacja webowa** (logowanie, profil z kluczami i konfiguracją hooków, panel admina, widok biura na żywo) oraz **scena 3D biura z postaciami na żywo** i **wdrożenie** (Docker + Portainer). Wszystkie zadania planu są zrobione.

Każde zadanie to osobny PR z code review (także GitHub Copilot) i testami.

| # | Zadanie | Status | PR |
|:-:|---|:-:|:-:|
| – | Projekt (cele, prywatność, stany, wygląd) i plan implementacji (13 zadań, TDD) | ✅ | – |
| 1 | Szkielet solucji .NET 10, konfiguracja `ATO_*`, `/healthz` | ✅ | [#1](https://github.com/toper/Toper.AgentTeamOffice/pull/1) |
| 2 | Baza SQLite, konta, logowanie cookie, limity prób | ✅ | [#2](https://github.com/toper/Toper.AgentTeamOffice/pull/2) |
| 3 | Klucze API (tylko hashe) i profil | ✅ | [#3](https://github.com/toper/Toper.AgentTeamOffice/pull/3) |
| 4 | Silnik stanu biura (osoba → sesja → subagent, wygasanie) | ✅ | [#4](https://github.com/toper/Toper.AgentTeamOffice/pull/4) |
| 5 | Ingest zdarzeń z hooków (`POST /api/v1/events`) | ✅ | [#5](https://github.com/toper/Toper.AgentTeamOffice/pull/5) |
| 6 | SignalR: snapshot, delty, wygasanie | ✅ | [#6](https://github.com/toper/Toper.AgentTeamOffice/pull/6) |
| 7 | API panelu admina (użytkownicy, biurka, klucze) | ✅ | [#7](https://github.com/toper/Toper.AgentTeamOffice/pull/7), [#8](https://github.com/toper/Toper.AgentTeamOffice/pull/8) |
| 8 | Skrypty hooka z allowlistą (PowerShell, bash) i generator konfiguracji | ✅ | [#9](https://github.com/toper/Toper.AgentTeamOffice/pull/9) |
| 9 | Frontend: szkielet Vue 3, logowanie, magazyn biura na żywo | ✅ | [#10](https://github.com/toper/Toper.AgentTeamOffice/pull/10) |
| 10 | Widoki „Mój profil” i „Admin” | ✅ | [#11](https://github.com/toper/Toper.AgentTeamOffice/pull/11) |
| 11 | Scena biura 3D w izometrii (Three.js, modele Kenney) | ✅ | [#12](https://github.com/toper/Toper.AgentTeamOffice/pull/12) |
| 12 | Postacie na żywo i animacje stanów | ✅ | [#14](https://github.com/toper/Toper.AgentTeamOffice/pull/14) |
| 13 | Obraz Docker, stack Portainera, reverse proxy, instrukcja wdrożenia | ✅ | [#13](https://github.com/toper/Toper.AgentTeamOffice/pull/13) |

## 📖 Dokumentacja

- 📐 [Dokument projektowy](docs/superpowers/specs/2026-12-10-agent-team-office-design.md): po co, co i dlaczego tak
- 🧭 [Plan implementacji](docs/superpowers/plans/2026-12-10-agent-team-office.md): zadania krok po kroku
- 🎨 [Szkice stylu biura](docs/superpowers/specs/assets/2026-12-10-szkice-stylu-biura.html): wybrany wariant B

🚀 [Wdrożenie](#-wdrożenie) i 🧑‍💻 [instrukcja dla członka zespołu](#-instrukcja-dla-członka-zespołu): kroki w tym pliku.

## 🙏 Inspiracje

- [Gather](https://www.gather.town/): wirtualne biuro, w którym zespół widzi się nawzajem przy biurkach.
- [Kenney](https://kenney.nl): darmowe modele 3D mebli (CC0).
- [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) (MIT) w wersji webowej [ch-bas/rocketbox-threejs](https://github.com/ch-bas/rocketbox-threejs): realistyczne postacie i ich animacje.
