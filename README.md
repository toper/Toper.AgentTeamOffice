<div align="center">

# 🏢 Toper.AgentTeamOffice

**Wspólne, izometryczne biuro, w którym widać na żywo, nad czym pracuje cały zespół i co robią jego agenci Claude Code.**

<img src="docs/assets/office-sketch.svg" alt="Szkic biura: Marek pisze kod, jego subagent Explore szuka w biblioteczce, Ania myśli oparta o krzesło" width="640">

<sub><i>Szkic koncepcyjny docelowego wyglądu</i></sub>

<br>

![Status](https://img.shields.io/badge/status-projektowanie-8b5cf6?style=flat-square)
![.NET](https://img.shields.io/badge/.NET-10-512BD4?style=flat-square&logo=dotnet&logoColor=white)
![Vue](https://img.shields.io/badge/Vue-3-42b883?style=flat-square&logo=vuedotjs&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-izometria-000000?style=flat-square&logo=threedotjs&logoColor=white)
![SignalR](https://img.shields.io/badge/SignalR-na_%C5%BCywo-0078D4?style=flat-square)
![Docker](https://img.shields.io/badge/Docker-jeden_kontener-2496ED?style=flat-square&logo=docker&logoColor=white)

[Jak to działa](#-jak-to-działa) •
[Prywatność](#-prywatność-przede-wszystkim) •
[Architektura](#-architektura) •
[Plan prac](#-plan-prac) •
[Dokumentacja](#-dokumentacja)

</div>

---

## ✨ O co chodzi

Każdy w zespole pracuje z Claude Code i każdy ma swoich agentów i subagentów. Toper.AgentTeamOffice zbiera to w **jednym biurze w przeglądarce**:

- 🪑 **Każdy ma swoje biurko** z wizytówką. Puste biurko oznacza, że tej osoby dziś nie ma.
- 🧑‍💻 **Postać podpisana imieniem** pokazuje, co w tej chwili robi jej Claude Code.
- 🧑‍🤝‍🧑 **Subagenci pojawiają się jako osobne postacie** („Marek · Explore”), chodzą do biblioteczki i wracają.
- 🏷️ **Nad biurkiem widać, nad czym pracuje dana osoba:** `katalog · gałąź` i tytuł sesji.
- 🔒 **Promptów nie widać.** Nigdy nie opuszczają komputera członka zespołu.

Aplikację hostujesz u siebie, w jednym kontenerze Docker pod własną domeną. Koledzy podpinają swoje Claude Code jednym wpisem w `settings.json`.

## 🎭 Co widać w biurze

| | Postać… | Kiedy |
|:-:|---|---|
| ⌨️ | **siedzi przy komputerze i pisze** | agent edytuje pliki, uruchamia komendy (`Edit`, `Write`, `Bash`, …) |
| 📚 | **idzie do biblioteczki** | agent czyta i szuka (`Read`, `Grep`, `Glob`, `WebSearch`, `WebFetch`) |
| 💭 | **odchyla się na krześle i myśli** | model pracuje między wywołaniami narzędzi |
| ✋ | **podnosi rękę** | agent czeka na zgodę użytkownika |
| 😌 | **siedzi spokojnie, monitor przygaszony** | tura zakończona, agent czeka na kolejne polecenie |
| 🚪 | **wchodzi / wychodzi drzwiami** | sesja się zaczyna / kończy (albo wygasa po dłuższej ciszy) |

Kilka równoległych sesji jednej osoby to pomocnicy przy jej biurku. Przy biurku widać do 4 subagentów, resztę jako odznakę `+N`.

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
- tytuł sesji

</td><td>

- treść promptów i odpowiedzi
- argumenty narzędzi (`tool_input`) i ich wyniki
- pełne ścieżki plików
- komendy shella
- treść kodu
- ścieżka do transkryptu

</td></tr>
</table>

Do tego: tylko HTTPS, klucze i hasła przechowywane wyłącznie jako hashe, cała strona za logowaniem, limity prób logowania i zapytań.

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
| Biuro | Vue 3, Three.js (kamera ortograficzna = izometria), modele low-poly [Kenney](https://kenney.nl) (CC0) |
| Hook | PowerShell (Windows) / bash + curl (macOS, Linux), bez dodatkowych instalacji |
| Wdrożenie | jeden obraz Docker, stack w Portainerze, nginx jako reverse proxy |

## 🗺️ Plan prac

Projekt jest na etapie **zatwierdzonego projektu i planu implementacji**.

- [x] Projekt (cele, prywatność, stany, wygląd)
- [x] Plan implementacji (13 zadań, TDD)
- [ ] Serwer: konta, klucze, silnik stanu, ingest, SignalR, panel admina
- [ ] Skrypty hooka z allowlistą i generator konfiguracji
- [ ] Frontend: logowanie, profil, admin
- [ ] Scena biura 3D w izometrii
- [ ] Postacie na żywo i animacje stanów
- [ ] Obraz Docker, stack Portainera, konfiguracja nginx

## 📖 Dokumentacja

- 📐 [Dokument projektowy](docs/superpowers/specs/2026-12-10-agent-team-office-design.md): po co, co i dlaczego tak
- 🧭 [Plan implementacji](docs/superpowers/plans/2026-12-10-agent-team-office.md): zadania krok po kroku
- 🎨 [Szkice stylu biura](docs/superpowers/specs/assets/2026-12-10-szkice-stylu-biura.html): wybrany wariant B

Instrukcje wdrożenia i podłączenia Claude Code pojawią się tutaj razem z pierwszą działającą wersją.

## 🙏 Inspiracje

- [agent-town-claude-code](https://github.com/samsonchen/agent-town-claude-code) (Apache-2.0): pomysł biura dla agentów Claude Code. Toper.AgentTeamOffice to osobna implementacja: wieloosobowa, webowa i hostowana samodzielnie.
- [Kenney](https://kenney.nl): darmowe modele 3D (CC0).
