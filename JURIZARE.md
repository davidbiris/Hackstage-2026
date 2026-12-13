# Pentru juriu: unde se vede fiecare criteriu în repo

Hackstage 2026 · echipa David, Iarina, Marius

## Problema, pe scurt

În timpul festivalului toată lumea postează story-uri și TikTok-uri. După ultima zi conținutul organic se oprește, exact când festivalul începe să vândă biletele pentru anul următor. Noi transformăm festivalul într-un **Wrapped personal**: o poveste scurtă, gata de distribuit, cu momentele tale, artiștii tăi și câți oameni erau acolo cu tine.

Totul se generează automat, din trei surse:

1. **Profilul participantului:** ce persona e și la ce seturi a fost.
2. **Clipurile:** un pipeline care găsește singur cele mai tari momente dintr-o înregistrare de concert și scoate clipuri verticale cu subtitrări, pentru organizator și pentru Wrapped.
3. **Numerele:** camere care doar **numără** oamenii, fără să-i identifice. Numărătoarea e legată de lineup, așa că fiecare clip are cifra lui („11.200 de oameni au sărit la …”).

## Lanțul, de la cameră la story

| Pas | Ce se întâmplă | Unde e în repo |
| --- | --- | --- |
| 1. Numărăm | O bandă trasă peste o intrare din imaginea camerei. Fiecare cap care o traversează adaugă exact 1, fără identitate, fără fețe. | [`camera-counts/gatecount/flow.py`](camera-counts/gatecount/flow.py) |
| 2. Știm unde e lumea | Zone legate prin camere: o trecere mută o persoană dintr-o zonă în alta, în timp real. | [`anomaly-detection/live/zones.py`](anomaly-detection/live/zones.py), [`anomaly-detection/cameras.json`](anomaly-detection/cameras.json) |
| 3. Legăm de lineup | Câți oameni au fost la fiecare set, pentru Wrapped. | `GET /live/audience` → [`anomaly-detection/wrapped/main_stage_audience.json`](anomaly-detection/wrapped/main_stage_audience.json) |
| 4. Găsim momentele | Înregistrarea setului → detectoare audio și video → Gemini judecă doar shortlist-ul → clipuri 9:16 cu subtitrări. | [`crowd-analysis/`](crowd-analysis/README.md) |
| 5. Clip + cifră + set | Fiecare clip primește setul, scena și numărul de oameni de la ora lui. | [`schedule/contracts/crowd_analysis_map.json`](schedule/contracts/crowd_analysis_map.json), [`schedule/server/src/content/crowdAnalysis.ts`](schedule/server/src/content/crowdAnalysis.ts) |
| 6. Wrapped | Persona, ore de muzică, top artiști, „Momentul tău” cu clipul și cifra. | [`schedule/web/src/wrapped/`](schedule/web/src/wrapped/StoryPlayer.tsx), [`schedule/server/src/content/persona.ts`](schedule/server/src/content/persona.ts) |

Cifra vine doar din numărătoarea camerelor sau dintr-o cifră oficială. Când nu există niciuna, clipul apare fără cifră: nu arătăm estimări.

---

## Impact (30%)

*Cât de mult crește audiența, implicarea sau vizualizările, ori serviciul pentru artiști, talente și clienți.*

- **Conținut organic după festival.** Wrapped-ul e făcut să fie distribuit: card de share, câte o idee pe card, sunet live din filmările festivalului. Spec-ul, card cu card, și de ce funcționează fiecare tipar preluat din Spotify Wrapped: [`schedule/docs/wrapped_and_creators_spec.md`](schedule/docs/wrapped_and_creators_spec.md).
- **Personal, deci distribuit.** „Ai zis că asculți X. Ai fost la 9 seturi de Y.” Comparăm genurile declarate la onboarding cu ce a văzut omul de fapt: [`schedule/server/src/content/persona.ts`](schedule/server/src/content/persona.ts), cu 6 persona-uri.
- **Organizatorul primește clipuri gata de postat**, cu caption în română pentru fiecare canal, fără să monteze nimic. Tab-ul Creators arată noaptea set cu set, cu cifrele și momentele fiecăruia, și cum va arăta postarea pe fiecare canal ([`SetView.tsx`](schedule/web/src/admin/creators/SetView.tsx), [`PostPreview.tsx`](schedule/web/src/admin/creators/PostPreview.tsx), [`copy.ts`](schedule/server/src/content/copy.ts)).
- **Mesaje scrise din numerele omului.** Wrapped-ul alege dintre 35 de mesaje în română pe cele care se potrivesc cifrelor fiecăruia, inclusiv „ai fost la setul în care…” când omul a prins un moment detectat ([`copy.ts`](schedule/server/src/content/copy.ts)).
- **Serviciu pentru artiști:** pentru fiecare set primesc cele mai tari momente ale lor, ca shorts, plus câți oameni au fost la ei.
- **După story:** feed-ul de Highlights cu insigna „Ai fost aici” pe momentele la care omul a confirmat că a fost ([`schedule/web/src/screens/Highlights.tsx`](schedule/web/src/screens/Highlights.tsx)).

## Funcționalitate (25%)

*Gradul de funcționare al prototipului, demonstrat în demo-ul live.*

Ce rulează cap-coadă acum:

| Ce | Dovada |
| --- | --- |
| Încarci un set din dashboard și primești shorts | Creators → Surse video → **Încarcă un set** ([`ClipperUpload.tsx`](schedule/web/src/admin/creators/ClipperUpload.tsx) → [`crowd-analysis/highlights/service.py`](crowd-analysis/highlights/service.py)). Testat cap-coadă: un fragment de 4 minute e procesat în aproximativ 5 minute. |
| Clipuri reale pentru 7 seturi | 7 seturi procesate (10 clipuri candidate fiecare), 18 clipuri exportate pentru aplicație în [`crowd-analysis/app_export/`](crowd-analysis/app_export/hackstage-fest-2026). Costul Gemini: aproximativ 0,07 $ pe set (tabelul din [nota clipper-ului](Crowd%20analysis%20slice%20-%20concert%20highlight%20clipper.md)). |
| Wrapped din datele unui user | [`StoryPlayer.tsx`](schedule/web/src/wrapped/StoryPlayer.tsx) + [`cards.tsx`](schedule/web/src/wrapped/cards.tsx): cardurile vin din backend ca JSON și se afișează după tip. |
| Numărătoare în timp real | `/live/zones`, `/live/people`, `/live/audience` pe ceasul festivalului ([`anomaly-detection/README.md`](anomaly-detection/README.md#zones-and-cameras)). |
| Alerte live cu acțiune propusă | Dashboard-ul `/ops` ([`ops-dashboard/`](ops-dashboard/README.md)): hartă colorată după alertă, feed de alerte, „trimite oamenii la toaleta din nord, 4 min de mers”. |
| Creators, set cu set | `/admin/creators`: fiecare set cu cifra lui, momentele, clipurile de aprobat și previzualizarea postării ([`SetView.tsx`](schedule/web/src/admin/creators/SetView.tsx)). |
| Teste | Python: 20 + 23 ([`anomaly-detection/tests/`](anomaly-detection/tests)), 24 ([`camera-counts/tests/`](camera-counts/tests)). TypeScript: 71 în [`schedule/server/src/`](schedule/server/src) (`*.test.ts`). |

**Cum pornești demo-ul** (configurațiile sunt în [`.claude/launch.json`](.claude/launch.json)):

```powershell
.venv\Scripts\python -m uvicorn server:app --app-dir ops-dashboard --port 8000   # /live + /ops
npm --prefix schedule/server run dev                                             # API aplicație, port 8787
npm --prefix schedule/web run dev                                                # aplicația + dashboard, port 5173
cd crowd-analysis; .\.venv\Scripts\python.exe -m highlights serve                # clipper, port 8790
```

Aplicația participantului e la `http://localhost:5173/home`, Wrapped-ul la `/wrapped`, iar dashboard-ul organizatorului la `/admin` (tab-uri: Acasă, Live ops, Lineup, Creators, Public, Setări și demo).

## Originalitate (20%)

*Noutatea ideii și a abordării.*

- **Wrapped pentru un eveniment live, nu pentru streaming.** Cifra din story („unul din 11.200”) vine de la camere, iar clipul vine din filmarea festivalului, din același moment.
- **Audio întâi, AI scump la urmă.** Detectoarele locale (sunet, bas, drop-uri, aplauze, cor, mișcarea mulțimii, luminile de la telefoane) scot candidații, iar Gemini vede doar shortlist-ul. Fiecare set e comparat cu nivelul lui normal, așa că un set liniștit de după-amiază nu concurează cu headliner-ul: [`highlights/fuse.py`](crowd-analysis/highlights/fuse.py), [`highlights/audio.py`](crowd-analysis/highlights/audio.py), [`highlights/visual.py`](crowd-analysis/highlights/visual.py).
- **Vocea artistului separată de pe mix** (Demucs), ca să deosebim când artistul vorbește cu publicul de când cântă. Așa apar subtitrări ca „HANDS IN THE AIR” sau „TOATĂ LUMEA CÂNTĂ”, niciodată versuri: [`highlights/stems.py`](crowd-analysis/highlights/stems.py), [`highlights/captions.py`](crowd-analysis/highlights/captions.py).
- **Clasament „craziness”, set cu set, cu clipurile puse unul lângă altul**, ca organizatorul să primească doar ce merită postat: [`highlights/rank.py`](crowd-analysis/highlights/rank.py).
- **9:16 adevărat:** cadrul urmărește persoana dominantă din fiecare plan, apoi e mărit cu AI: [`highlights/reframe.py`](crowd-analysis/highlights/reframe.py).
- **Numărare fără identitate.** Contorul nu urmărește persoane: fiecare cap adaugă partea din bandă pe care a parcurs-o, așa că numărătoarea rezistă într-o mulțime densă: [`camera-counts/README.md`](camera-counts/README.md#how-it-counts).
- **Profile pe trasee reale.** Fiecare participant simulat pornește de la traseul real al unui telefon la Pukkelpop 2012 (detectoare Wi-Fi): [`forecast/profiles/README.md`](forecast/profiles/README.md).

## Aplicabilitate (15%)

*Cât de realist poate fi implementată soluția în industrie.*

- **Cost și timp mici:** aproximativ 0,07 $ și 10 minute pe set, pe un singur GPU. Doar clipurile din shortlist pleacă din calculator, la 480p.
- **Confidențialitate:** fără localizare live, GPS sau fețe. Prezența vine din programul userului și din ce confirmă el seara; camerele produc doar numere agregate ([`schedule/docs/hackstage_content_plan.md`](schedule/docs/hackstage_content_plan.md)). Și în dashboard, tab-ul Public arată doar totaluri, fără niciun rând per user ([`Audience.tsx`](schedule/web/src/admin/tabs/Audience.tsx)).
- **Pentru orice festival:** numele, nopțile și scenele vin dintr-un singur fișier de configurare ([`schedule/contracts/festival.json`](schedule/contracts/festival.json)), iar textele nu conțin nimic hardcodat.
- **Drepturi și branding din proiectare:** la upload se bifează dacă drepturile sunt clarificate; fără bifă, clipurile rămân blocate. Numele de brand sunt filtrate din textul ars în clip, iar momentul-cheie apare în primele 8 secunde ([`crowd-analysis/README.md`](crowd-analysis/README.md#rules-from-the-attendee-app-scheduledocsfor_davidmd)).
- **Cifre corecte:** un caption folosește doar cifra măsurată sau oficială. Gemini nu are voie să estimeze și scrie „mii de oameni” când nu are o cifră, iar aplicația preferă un clip fără cifră decât unul cu o cifră inventată.
- **Părți care se leagă prin contracte JSON:** [`Hackstage plan 3 workstreams and how they link.md`](Hackstage%20plan%203%20workstreams%20and%20how%20they%20link.md), [`schedule/API.md`](schedule/API.md).
- **Licențe:** toate componentele clipper-ului sunt permisive, fără nimic AGPL sau non-comercial ([lista](crowd-analysis/README.md#licences-of-components)). Excepție: contorul de capete folosește un model CC BY-NC și `ultralytics` (AGPL), bune pentru hackathon, de înlocuit înainte de producție.

## Prezentare (10%)

*Claritatea pitch-ului și a demo-ului.*

Fiecare moment din pitch are un ecran în spate:

| Pitch | Ecran | Cod |
| --- | --- | --- |
| „Spotify Wrapped, dar al festivalului” | `/wrapped` | [`wrapped/StoryPlayer.tsx`](schedule/web/src/wrapped/StoryPlayer.tsx) |
| „Din profil: persona și artiștii la care ai fost” | cardul de persona din `/wrapped` | [`persona.ts`](schedule/server/src/content/persona.ts) |
| „Dashboard-ul generează clipurile automat” | `/admin/creators?s=surse` | [`ClipperUpload.tsx`](schedule/web/src/admin/creators/ClipperUpload.tsx) |
| „Știm câți oameni sunt, fără să-i identificăm” | `/admin/live`, `http://localhost:8000/ops/` | [`zones.py`](anomaly-detection/live/zones.py), [`flow.py`](camera-counts/gatecount/flow.py) |
| „Corelăm numerele cu lineup-ul” | `/admin/creators`, set cu set | [`crowd_analysis_map.json`](schedule/contracts/crowd_analysis_map.json), [`crowdAnalysis.ts`](schedule/server/src/content/crowdAnalysis.ts) |

---

## Ce e real și ce e simulat

Spus deschis, ca să nu fie confuzii:

- **Real:** lineup-ul 2026 al Nibiru și cifrele Spotify ale artiștilor ([`data/lineup/`](data/lineup/README.md)), harta oficială ([`data/map/`](data/map/README.md)), traseele Wi-Fi de la Pukkelpop 2012, filmările de concert procesate de clipper.
- **Inventat:** orele seturilor (nu s-a publicat programul pe zile). Cinci artiști sunt adăugați pentru demo, pentru că avem filmări cu ei, și sunt marcați `demo_addition: true`.
- **Simulat:** gusturile și biletele participanților, cifrele de la camerele care nu au clip, incidentele pentru alerte. Detecția de anomalii e măsurată doar pe zile simulate, iar contorul de camere nu are încă o eroare măsurată față de o numărătoare reală.
- **Încă template:** textele Wrapped-ului vin din template-uri. Locul pentru LLM e pregătit în [`copy.ts`](schedule/server/src/content/copy.ts).

## Ce am folosit (regulament, art. 5.2)

- **Seturi de date:** Pukkelpop 2012, loguri Wi-Fi (Bonné et al. 2013; King & Bode 2022), CC BY-SA 4.0, în [`data/pukkelpop/`](data/pukkelpop/README.txt). Paginile de artist Spotify, citite manual ([`spotify_raw.json`](data/lineup/spotify_raw.json)). MOT20 și experimentele Jülich, pentru testarea contorului (nu sunt în git).
- **Modele și biblioteci:** lista completă, cu licențe, e în [`crowd-analysis/README.md`](crowd-analysis/README.md#licences-of-components) și în fișierele `requirements.txt` sau `package.json` din fiecare folder.
- **AI în produs:** Gemini (`gemini-3.8-flash`) judecă și ordonează clipurile și scrie caption-urile. Modele locale: AudioSet AST, Demucs, Whisper, CLAP, SigLIP, DETR, Real-ESRGAN, YOLO pentru capete.
- **AI la dezvoltare:** codul a fost scris cu asistența Claude Code. Aproximativ două treimi din commit-uri au Claude drept co-autor.
