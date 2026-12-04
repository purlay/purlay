# Purlay — Product glossary (`GLOSSARY.md`)

The words the product uses for its own things, in English and Turkish. Every client — the web client, the native
Apple apps and any later one — uses these words, in its own interface and in what it tells people. This repository
owns the list (D-359); a client that needs a term it does not have adds it here first.

A term's **form** matters as much as its word: where a string is a button, a title or a sentence, it follows the
copy rules of D-348 (short strings end without a period, buttons keep the bare verb).

## Address form

| Language | Rule |
|---|---|
| Turkish | **siz** everywhere (D-350). A command on a control keeps the bare verb (*Kaydet*, *Oturum aç*); everything said to the person is *siz* (*oturum açın*, *yapabilirsiniz*) and *your* is *-iniz* (*Profiliniz*). *Sen* forms are not used. |
| English | Second person, plain: *you*, *your*. British spelling and typographic apostrophes (D-351). |

## Terms

Turkish is written in the sentence case the web uses; the Apple apps may set it in title case (*Oturum Aç*) where
their platform does. The word is the same.

| Concept | English | Turkish | Notes |
|---|---|---|---|
| Sign in (verb, button) | Sign in | Oturum aç | Forms: *oturum açın*, *yeniden oturum açın*, *oturum açtınız*, *oturum açılamıyor* |
| Sign in (noun) | Sign-in | Oturum açma | *Oturum açma bağlantısı*, *şirketle oturum açma*, *oturum açma yöntemi*. Never *giriş* |
| Sign in with a provider | Sign in with GitHub | GitHub ile oturum açma | Button: *GitHub ile devam et* where the screen says "continue" |
| Single sign-on | Single sign-on | Tek oturum açma | |
| Sign out | Sign out | Oturumu kapat | Forms: *oturumu kapatın*, *oturum kapatılamadı*. Never *çıkış yap* |
| Sign out everywhere | Sign out everywhere | Her yerde oturumu kapat | |
| Session | Session | Oturum | A signed-in browser or device; *Oturumunuz sona erdi* |
| Two-step verification | Two-step verification | İki adımlı doğrulama | *İki Adımlı Doğrulama* as a title. Never *two-factor* or *iki faktörlü* |
| Authenticator app | Authenticator | Doğrulayıcı | A workspace's own is *çalışma alanı doğrulayıcısı* |
| Delete account | Delete account, Delete my account | Hesabı sil, Hesabımı sil | The person's own account. Never *Erase* in the interface |
| Workspace | Workspace | Çalışma alanı | |
| Channel | Channel | Kanal | |
| Thread | Thread | Thread | Never *konu*, which is a channel's topic (D-348) |
| Deep Work | Deep Work | Deep Work | The feature's name in both languages, never *Derin Çalışma* (D-348) |
| Projects (rail door) | Projects | Projeler | The product name stays *Purlay Projects* |
| Work item | Item | İş | *Yeni iş*. Never *görev*. A finished item is *Bitti*, never *Biten* (D-348) |
| No project | No project | Projesiz | The items that belong to no project |
| Project, template | Project, Template | Proje, Şablon | *Şablon olarak kaydet* |
| Blank (template) | Blank | Boş | The template of one type and four statuses, nothing ready-made (design §6.33) |
| Stage | Stage | Aşama | The Overview's word for a container; a template may name its type otherwise |
| Overview, My work | Overview, My work | Genel bakış, İşlerim | Sidebar entries |
| A project's sidebar level | Projects (the back row, *Back to all projects* to a screen reader); Switch project; Find a project; No project matches; N days late; Due {date}; Done {date}; Archived | Projeler (*Tüm projelere dön*); Proje değiştir; Proje bul; Eşleşen proje yok; N gün gecikti; Son tarih {date}; {date} bitti; Arşivlendi | A project opened from the sidebar shows its own level: the back row says the crumb's word, the header opens the switcher (left menu v1, D-376) |
| Hide sidebar | Hide sidebar; Hide or show the sidebar; Close navigation | Kenar çubuğunu gizle; Kenar çubuğunu gizle ya da göster; Gezinmeyi kapat | ⌘\ or Ctrl \ on a wide window; on a phone the drawer's own Close (left menu v1, decision 7) |
| Lead (of a project), due date | Lead, Due | Proje sorumlusu, Son tarih | *Proje sorumlusu* as a label (a filter, a column, a field), so it is never read as the person doing an item; *Sorumlu* only inside a sentence about the project. Never *Bitiş* for a due date |
| Assignee (of an item) | Assignee | Atanan kişi | Who an item is given to. Never *Sorumlu*, which is the project's lead |
| Status (of an item) | Status | Durum | Set by a person |
| Key (of a project, an item) | Key | Anahtar | `IZM`, `IZM-14`: capitals and digits, the same in both languages (design §6.26) |
| Priority | Priority: Urgent, High, Medium, Low, None | Öncelik: Acil, Yüksek, Orta, Düşük, Yok | Set by a person; *None* is every item's until then (design §6.26) |
| Manual order | Manual order, Move up, Move down | Elle sıralama, Yukarı taşı, Aşağı taşı | The order a person sets by dragging rows or by the keyboard, a rank per item among its siblings (design §6.28); the List's default sort |
| Hide finished, More filters | Hide finished, More filters… | Bitti olanları gizle, Diğer filtreler… | The List's Filter menu: the finished items left out; the other clauses of a filter (design §6.34) |
| Health (of a project) | Health | Gidişat | Derived; never *Durum* |
| What changed (the recorded week) | What changed, as recorded; Got worse, Back on track, Finished, Dates moved | Ne değişti, kayda göre; Kötüleşen, Yoluna dönen, Biten, Tarihi değişen | A project's changes of health, finishes and moved dates, each written when it happened and never rebuilt (D-375) |
| No history yet (the hero's note) | No history yet, nothing compared with last week; *No history yet* where narrow | Henüz geçmiş yok, geçen haftayla karşılaştırılmıyor; *Henüz geçmiş yok* where narrow | At the right of Portfolio health's title row, its whole sentence in the tip; a phone's line under the figures says *No history yet: nothing is compared with last week* (v1.7 §5) |
| Weekly review (the head's switch) | Weekly review; *Review* at 860 px or less | Haftalık değerlendirme; *Değerlendirme* at 860 px or less | The Overview head's switch; the title in review mode keeps the long name (v1.7 §6) |
| Daily date check | Daily date check | Günlük tarih kontrolü | The server's daily pass that records what the calendar moved: a date passed, a stage came within 7 days (D-375) |
| Delivered (a project) | Delivered, On time, N days late | Teslim edildi, Zamanında, N gün geç | A project finished, against the due date it had then |
| The Overview's lists of finished and due work | Finished, last 7 days; Projects delivered; Items finished; Done this month; Stages closed; Due in the next 7 days | Son 7 günde biten; Teslim edilen projeler; Biten işler; Bu ay biten; Kapanan aşamalar; 7 gün içinde son günü gelen | The drill lists behind the hero's figures and the legend's Done row: each lists exactly what its number counts (dashboard v1.7 §2) |
| The Table's order and its line | Sorted by Due date, soonest first; Health, worst first, grouped; Group by health; Showing 2 of 20 projects; No lead | Sıralama: Son gün, en yakını önce; Gidişat, en kötüsü önce, gruplu; Gidişata göre grupla; 20 projeden 2 gösteriliyor; Sorumlu yok | The Table's headers sort it, health worst first and grouped by default; the line under its tabs says how many projects are shown and in which order; *Sorumlu yok* is the Lead filter's value for a project nobody leads (dashboard v1.7 §3) |
| A filter that keeps nothing | No project matches these filters; Closest: Without Type: 2 projects; Every health; Show every health | Bu filtrelere uyan proje yok; En yakın: Tür olmadan: 2 proje; Tüm gidişatlar; Tüm gidişatları göster | One card in place of a page of zeros, on the Dashboard and in the Table: it says why in one sentence, shows each filter as a chip, and *En yakın* offers the result with one filter taken away (dashboard v1.7 §4) |
| A project in numbers (the summary above its List and Board) | Project in numbers; 34 open, 6 overdue, 4 due this week, 2 of 4 stages, 18 of 52 items done | Sayılarla proje; 34 açık, 6 gecikmiş, 4 bu hafta son günü gelen, 2/4 aşama, 18 / 52 iş bitti | Counts items, as the head's progress does; *this week* runs from today to the week's Sunday, overdue work not in it; the stage is the head's current one among the stages by number (dashboard v1.7 §8) |
| Needs attention | Needs attention | Dikkat isteyenler | The Overview's late and at-risk projects; never *İlgi bekleyenler* |
| Items due (on a day) | Items due | Son tarihi gelen işler | Counted by due date; never *bitecek işler*, which forecasts a finish |
| Late, At risk, On track, Done | Late, At risk, On track, Done | Gecikmiş, Riskte, Yolunda, Bitti | A project's health |
| Board, List, Calendar | Board, List, Calendar | Pano, Liste, Takvim | A project's views |
| Discuss, Archive | Discuss, Archive | Konuş, Arşivle | *Konuş* opens or starts the item's thread |
| Sub-item | Sub-item | Alt iş | An item under an item; the template's type name is shown when it has one |
| Request ID | Request ID | İstek kimliği | The id the server gave a failed request, shown by its first nine characters for a person to quote (design §6.34) |
| Undo | Undo | Geri al | A toast's way back from the change it says |
| Blocks, Blocked by, Related | Blocks, Blocked by, Related | Engelliyor, Engelleniyor, İlişkili | *Engellendi* as the state word, *Engellenen işler* for the items; never *Engelli*, which means disabled (a person) |
| Finish anyway | Finish anyway | Yine de bitir | Finishing a blocked item, by the lead or an admin, with a reason (D-366) |
| Start, Estimate, Logged, Remaining | Start, Estimate, Logged, Remaining | Başlangıç, Tahmin, Harcanan, Kalan | Hours and minutes as *3 sa 30 dk* |
| Timer | Timer | Sayaç | *Sayacı başlat*, *Sayacı durdur* |
| Progress | Progress | İlerleme | Of a parent, a stage, a project |
| Comment, Follow | Comment, Follow | Yorum, Takip et | |
| Timeline, Workload, Saved view | Timeline, Workload, Saved view | Zaman çizelgesi, İş yükü, Kayıtlı görünüm | |
| Saved items | Saved | Kaydedilenler | |
| Guest | Guest | Misafir | |
