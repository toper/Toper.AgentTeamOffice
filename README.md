<div align="center">

# 🏢 Biuro agentów

**Toper.AgentTeamOffice: wspólne, izometryczne biuro w przeglądarce, które na żywo pokazuje, co robią agenci Claude Code całego zespołu.**

<img src="docs/assets/office-scene.png" alt="Izometryczny widok biura w ciemnym motywie: dwanaście białych biurek z roślinami, jedenaście ma właścicieli, a tabliczki z imionami są przyklejone do bocznych desek biurek (Jarek K., Łukasz W., Paweł K., Arkadiusz G., Piotr K., Paweł M., Krzysztof G., Patrycja J., Damian T., Artur V., Rafał T.). Większość osób pisze przy komputerze, Paweł K. i Patrycja J. przeglądają regały z książkami, Piotr K. i Damian T. myślą z dymkiem z wielokropkiem, Arkadiusz G. podnosi rękę i czeka na zgodę z pomarańczowym pytajnikiem, obok Jarka stoją jego dwaj subagenci, wyglądający tak samo jak on, a na tylnej ścianie nad szafkami jest logo Pirios" width="800">

<sub><i>Widok biura w ciemnym motywie (zrzut z aplikacji na danych testowych)</i></sub>

<br>

![.NET](https://img.shields.io/badge/.NET-10-512BD4?style=flat-square&logo=dotnet&logoColor=white)
![Vue](https://img.shields.io/badge/Vue-3-42b883?style=flat-square&logo=vuedotjs&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-izometria-000000?style=flat-square&logo=threedotjs&logoColor=white)
![SignalR](https://img.shields.io/badge/SignalR-na_%C5%BCywo-0078D4?style=flat-square)
![Docker](https://img.shields.io/badge/Docker-jeden_kontener-2496ED?style=flat-square&logo=docker&logoColor=white)

[Co widać](#-co-widać-w-biurze) •
[Jak dołączyć](#-jak-dołączyć) •
[Prywatność](#-prywatność) •
[Jak to działa](#%EF%B8%8F-jak-to-działa) •
[Wdrożenie](#-wdrożenie-dla-administratora) •
[Rozwój](#%EF%B8%8F-rozwój)

</div>

---

## ✨ O co chodzi

Coraz więcej osób pracuje z Claude Code, często z kilkoma agentami i subagentami naraz. Biuro agentów pokazuje to w jednym miejscu: każda osoba ma swoje biurko, a jej postać na bieżąco odgrywa to, co robi jej agent. Pisze, czyta, szuka w internecie, czeka na zgodę albo odpoczywa po skończonej turze.

To **wizualizacja pracy agentów, a nie narzędzie do kontroli.** Nad postaciami widać tylko imiona. Biuro nie wie, nad jakim projektem ktoś pracuje, i nie dostaje treści promptów, kodu ani komend (szczegóły w sekcji [Prywatność](#-prywatność)).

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

- 🪑 **Każdy ma swoje biurko** z tabliczką z imieniem na bocznej desce (widać ją po przybliżeniu). Puste biurko oznacza, że tej osoby dziś nie ma. Gdy wszystkie biurka są zajęte, biuro dobudowuje kolejną parę u wszystkich na żywo.
- 👤 **Każdy wybiera swoją postać** w „Mój profil” spośród 30 (15 kobiet i 15 mężczyzn, w strojach biurowych i codziennych). Zmianę od razu widać u wszystkich.
- 🧑‍🤝‍🧑 **Subagenci to mniejsze klony postaci swojego właściciela.** Stoją za jego krzesłem, nad głową mają typ agenta (np. „Explore”). Przy biurku widać do 5 subagentów, resztę jako odznakę `+N`. Kilka równoległych sesji jednej osoby to pomocnicy przy jej biurku.
- 🚪 **Zostawiona sesja w końcu wychodzi z biura.** Gdy z sesji długo nie przychodzą żadne zdarzenia, postać przechodzi w spoczynek, a potem wychodzi. Wraca przy pierwszej akcji agenta.
- 💬 **Czat dla oglądających** po prawej stronie: każdy zalogowany może coś napisać, a reszta widzi to na żywo. Biuro pamięta ostatnie 100 wiadomości do restartu serwera.
- 🌗 **Ciemny i jasny motyw** (przełącznik w górnym pasku, wybór zapamiętuje przeglądarka).

## 🧑‍💻 Jak dołączyć

Adres biura i firmowego katalogu pluginów dostaniesz od administratora biura.

### Plugin `biuro` (zalecane)

Plugin sam zakłada konto i klucz oraz podpina hooki. Wystarczy go zainstalować.

1. W Claude Code dodaj firmowy katalog pluginów (`/plugin marketplace add <adres katalogu>`), jeśli jeszcze go nie masz.
2. Zainstaluj plugin: `/plugin install biuro@pirios-plugins`. Claude Code zapyta o **imię widoczne w biurze**.
3. Uruchom Claude Code ponownie. Przy pierwszym starcie plugin rejestruje Cię w biurze i pokazuje komunikat „Zarejestrowano w biurze jako <imię>”. Gdy rejestracja się nie uda, zobaczysz powód. Gdy serwer nie odpowiada, plugin milczy i próbuje przy kolejnej sesji.

Polecenia pluginu:

| Polecenie | Co robi |
|---|---|
| `/biuro:otworz` | otwiera biuro w przeglądarce, od razu zalogowane na Twoje konto (jednorazowy link, nie pojawia się w rozmowie) |
| `/biuro:imie <nowe imię>` | zmienia imię w biurze; biurko, klucz i sesje zostają |

Aktualizacja do nowej wersji (potem nowa sesja Claude Code):

```bash
claude plugin marketplace update pirios-plugins
claude plugin update biuro@pirios-plugins
```

- Jeśli masz też ręczną konfigurację (`ATO_URL` / `ATO_KEY` w `settings.json`), ma ona pierwszeństwo: plugin niczego nie wysyła, a zdarzenia idą ręczną ścieżką na Twoje dotychczasowe konto.
- Odinstalowanie pluginu (`claude plugin uninstall biuro@pirios-plugins`) usuwa klucz z Twojego komputera. Konto w biurze zostaje, a administrator może je zablokować.

### Ręczna konfiguracja (bez pluginu)

1. Dostań od administratora **login i hasło** i zaloguj się na stronie biura.
2. Wejdź w **Mój profil**, utwórz **klucz** (pokazany jest tylko raz) i wybierz system (Windows albo macOS/Linux). Strona wygeneruje fragment `settings.json` i link do skryptu hooka.
3. Pobierz skrypt (`ato-hook.ps1` albo `ato-hook.sh`) do `~/.claude/hooks/` (Windows: `C:\Users\<UŻYTKOWNIK>\.claude\hooks\`). Wersja bash wymaga `curl` oraz `jq` albo `python3`.
4. Scal wygenerowany fragment z `~/.claude/settings.json`: wpisy z `env` (adres i klucz) oraz `hooks` dopisz do istniejących, nie usuwając własnych hooków. Na Windowsie zamień `<UŻYTKOWNIK>` na nazwę swojego konta.
5. **Uruchom ponownie Claude Code.** Po pierwszej akcji agenta Twoja postać pojawi się przy biurku.

Klucz możesz w każdej chwili unieważnić w „Mój profil”.

### Tylko popatrzeć

Do oglądania biura bez instalowania czegokolwiek służy wspólne konto podglądu (dane dostaniesz od administratora). Widzi tylko biuro i czat. Na czacie wpisuje się własny podpis, a przy wiadomości pojawia się znaczek „gość”.

## 🔒 Prywatność

Skrypt hooka **buduje wiadomość od zera z listy dozwolonych pól** i nie usuwa niczego z oryginału. Dzięki temu nowe pola, które Claude Code może kiedyś dodać, i tak nie wyjdą z komputera.

<table>
<tr><th>✅ Wysyłane</th><th>❌ Nigdy niewysyłane</th></tr>
<tr><td>

- typ zdarzenia (np. „agent użył narzędzia”)
- identyfikator sesji i subagenta, typ subagenta
- **nazwa** narzędzia (np. `Grep`)
- rodzaj powiadomienia (np. prośba o zgodę)

</td><td>

- treść promptów i odpowiedzi
- argumenty narzędzi (`tool_input`) i ich wyniki
- nazwa katalogu i ścieżki plików
- gałąź gita
- tytuł sesji
- komendy shella
- treść kodu
- ścieżka do transkryptu

</td></tr>
</table>

- **Serwer nie prowadzi historii.** Stan biura (kto co robi) jest tylko w pamięci i znika po restarcie. W bazie są wyłącznie konta, hashe kluczy i przydział biurek.
- **Hook nie spowalnia pracy.** Działa asynchronicznie i milczy przy błędach, więc nawet wyłączony serwer nie przeszkadza Claude Code.
- **Bezpieczeństwo:** tylko HTTPS (skrypt nie wyśle klucza zwykłym HTTP do innego hosta niż `localhost` / `127.0.0.1` / `::1`), klucze i hasła przechowywane wyłącznie jako hashe, cała strona za logowaniem, zmiana lub reset hasła kończy pozostałe sesje, limity prób logowania i zapytań.

Plugin i skrypty starsze niż 1.1.0 wysyłają jeszcze nazwę katalogu, gałąź i tytuł sesji. Serwer od razu je odrzuca: nie zapamiętuje ich i nie przekazuje do przeglądarek.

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

Claude Code przy każdym zdarzeniu (start sesji, użycie narzędzia, prośba o zgodę, koniec tury…) uruchamia w tle skrypt hooka. Skrypt wysyła na serwer kilka dozwolonych pól. Serwer zamienia zdarzenia na stany postaci i rozsyła zmiany na żywo do wszystkich, którzy mają biuro otwarte.

```mermaid
flowchart LR
    subgraph Z[Komputery zespołu]
        A1[Claude Code + ato-hook]
        A2[Claude Code + ato-hook]
        A3[Claude Code + ato-hook]
    end

    subgraph H[Serwer z Dockerem]
        N[reverse proxy<br/>TLS + WebSocket]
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
| Wdrożenie | jeden obraz Docker za reverse proxy z TLS |

## 🚀 Wdrożenie (dla administratora)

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

### Kopia zapasowa

- Cały stan (konta, hashe kluczy, ustawienia biurek) to baza SQLite `agentteamoffice.db` (plus pliki `agentteamoffice.db-wal` i `agentteamoffice.db-shm`, jeśli istnieją) w wolumenie `agent-team-office-data` (w kontenerze `/data`). **Kopia:** zatrzymaj kontener (w Portainerze Stop albo `docker stop agent-team-office`), a potem skopiuj cały zestaw `agentteamoffice.db*`:
  `docker run --rm -v agent-team-office-data:/data -v "$PWD":/backup alpine sh -c 'cp /data/agentteamoffice.db* /backup/'`
  i uruchom kontener ponownie. Bez zatrzymywania użyj kopii spójnej: `sqlite3 /data/agentteamoffice.db ".backup /backup/agentteamoffice.db"` (w kontenerze nie ma `sqlite3`, uruchom go w osobnym kontenerze z zamontowanym wolumenem).
- **Przywracanie:** zatrzymaj kontener, usuń z wolumenu stare `agentteamoffice.db*` i wgraj kopię (`cp` zestawu `agentteamoffice.db*` z powrotem do `/data` przez tymczasowy kontener jak wyżej; po `.backup` wystarczy sam plik `.db`), po czym uruchom kontener.
- W tym samym wolumenie, w katalogu `dp-keys/`, leżą klucze podpisujące ciasteczka logowania: dzięki nim redeploy nie wylogowuje użytkowników. Kopiuj je razem z bazą (bez nich po przywróceniu każdy zaloguje się raz jeszcze).
- Stan biura na żywo (kto gdzie siedzi) jest w pamięci i nie jest zapisywany: po restarcie biuro wypełnia się od nowych zdarzeń.

### Automatyczne aktualizacje

Workflow [`.github/workflows/docker-image.yml`](.github/workflows/docker-image.yml) po każdym pushu do `main` buduje obraz i wysyła go do rejestru Dockera z tagami `latest` i `RRRR.MM.DD-HHMM`. Adres rejestru i nazwa obrazu są w zmiennych repozytorium (`REGISTRY`, `IMAGE_NAME`), dane logowania w sekretach (`REGISTRY_USERNAME`, `REGISTRY_PASSWORD`). Bez zmiennej `REGISTRY` workflow się nie uruchamia.

Na serwerze wystarczy kontener z obrazem `<rejestr>/agent-team-office:latest` i [watchtower](https://containrrr.dev/watchtower/), który co kilka minut pobiera nowy obraz i restartuje kontener. Wolumen z danymi zostaje.

Przy instalacji z Portainera bez rejestru: **Pull and redeploy** z przebudowaniem obrazu (w pliku compose celowo nie ma `pull_policy: build`, żeby dało się wdrożyć też gotowy, lokalnie zbudowany tag wskazany w `ATO_IMAGE`).

### Plugin `biuro`

Plugin zawiera kopie skryptów z `hooks/`. Po każdej zmianie w `hooks/` uruchom `tools/Sync-PluginHooks.ps1 -PluginRepo <ścieżka do klonu firmowego repozytorium pluginów>`. Skrypt kopiuje oba pliki bajt w bajt do `plugins/biuro/scripts` i przypomina o podbiciu `version` w `plugins/biuro/.claude-plugin/plugin.json`.

## 🛠️ Rozwój

Wymagane: .NET 10 SDK i Node.js.

```bash
# serwer na http://localhost:5080 (tryb Development, bez wymogu HTTPS)
ATO_ADMIN_LOGIN=admin ATO_ADMIN_PASSWORD=<min. 10 znaków> ATO_DATA_DIR="$PWD/.data" \
  dotnet run --project src/Toper.AgentTeamOffice.Web --launch-profile http

# frontend na http://localhost:5173 (przekierowuje /api, /hubs i /hooks na serwer)
npm --prefix frontend ci
npm --prefix frontend run dev
```

Testy:

```bash
dotnet test                       # serwer i skrypty hooka
npm --prefix frontend test        # frontend (Vitest)
npm --prefix frontend run build   # sprawdzenie typów i build
```

Każda zmiana trafia do `main` przez pull request z testami i code review.

## 🙏 Podziękowania i licencje

- [Gather](https://www.gather.town/): inspiracja, wirtualne biuro, w którym zespół widzi się nawzajem przy biurkach.
- [Kenney](https://kenney.nl): modele 3D mebli (CC0).
- [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) (MIT) w wersji webowej [ch-bas/rocketbox-threejs](https://github.com/ch-bas/rocketbox-threejs): realistyczne postacie i ich animacje.
