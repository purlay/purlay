# Purlay — Product glossary (`GLOSSARY.md`)

The words the product uses for its own things, in English and Turkish. Every client — the web client, the native
Apple apps and any later one — uses these words, in its own interface and in what it tells people. This repository
owns the list (D-359); a client that needs a term it does not have adds it here first.

A term's **form** matters as much as its word: where a string is a button, a title or a sentence, it follows the
copy rules of D-348 (short strings end without a period, buttons keep the bare verb).

## Address form

| Language | Rule |
|---|---|
| Turkish | **siz** everywhere (D-350). A command on a control keeps the bare verb (*Kaydet*, *Oturum aç*); everything said to the person is *siz* (*oturum açın*, *yapabilirsiniz*) and *your* is *-iniz* (*Profiliniz*). *Sen* forms are not used. The product's name takes front-vowel endings: *Purlay’e*, *Purlay’i*, *Purlay’de*, *Purlay’den*, *Purlay’in*. |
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
| Report (a message or a person) | Report…, Report; Reports | Şikâyet et…, Şikâyet et; Şikâyetler | To those who run the workspace and the server (D-479). Never *bildir* nor *bildirim*, which is a notification |
| Workspace | Workspace | Çalışma alanı | |
| Forbidden word | Forbidden words | Yasaklı sözcükler | What a workspace does not allow in what is written in it (D-480). Of one word: *is not allowed*, *izin verilmiyor* |
| Channel | Channel | Kanal | |
| Channel topic | Topic | Açıklama | *Kanal açıklaması*; never *konu*, which is a thread (product owner, 2026-11-29) |
| Block (a person) | Block, Unblock; Blocked people | Engelle, Engeli kaldır; Engellenen kişiler | For the whole server, seen by nobody else (D-478). In the place of a message: *A message from somebody you blocked.*, *Engellediğiniz birinin mesajı.* Never *mute* nor *sessize al* |
| Conversation closed to somebody | This person cannot receive messages in this conversation right now | Bu kişi şu anda bu konuşmada mesaj alamıyor | Said to whoever cannot write in a direct message, whatever the reason; it never names a block (D-478) |
| Thread | Thread | Konu | *Konuyu aç*, *konuda yanıtla*, *Konular*; never *Thread* in Turkish (product owner, 2026-11-29; replaces D-348's *Thread*) |
| Deep Work | Deep Work | Odak Modu | *Odak Modunu başlat*, *Odak Modu açık*; never *Derin Çalışma* nor *Deep Work* in Turkish (product owner, 2026-11-29; replaces D-348's *Deep Work*) |
| Projects (rail door) | Projects | Projeler | The product name stays *Purlay Projects* |
| Work item | Item | İş | *Yeni iş*. Never *görev*. A finished item is *Bitti*, never *Biten* (D-348) |
| No project | No project | Projesiz | The items that belong to no project |
| Project, template | Project, Template | Proje, Şablon | *Şablon olarak kaydet* |
| Blank (template) | Blank | Boş | The template of one type and four statuses, nothing ready-made (design §6.33) |
| Stage | Stage | Aşama | The Overview's word for a container; a template may name its type otherwise |
| Overview | Overview | Genel bakış | The Projects sidebar's first entry and the Overview's title |
| Hide sidebar | Hide sidebar; Hide or show the sidebar; Close navigation | Kenar çubuğunu gizle; Kenar çubuğunu gizle ya da göster; Gezinmeyi kapat | ⌘\ or Ctrl \ on a wide window; on a phone the drawer's own Close (left menu v1, decision 7) |
| Lead (of a project), due date | Lead, Due | Proje sorumlusu, Son tarih | *Proje sorumlusu* as a label (a filter, a column, a field), so it is never read as the person doing an item; *Sorumlu* only inside a sentence about the project. Never *Bitiş* for a due date |
| Assignee (of an item) | Assignee | Atanan kişi | Who an item is given to. Never *Sorumlu*, which is the project's lead |
| Status (of an item) | Status | Durum | Set by a person |
| Key (of a project, an item) | Key | Anahtar | `IZM`, `IZM-14`: capitals and digits, the same in both languages (design §6.26) |
| Priority | Priority: Urgent, High, Medium, Low, None | Öncelik: Acil, Yüksek, Orta, Düşük, Yok | Set by a person; *None* is every item's until then (design §6.26) |
| Manual order | Manual order, Move up, Move down | Elle sıralama, Yukarı taşı, Aşağı taşı | The order a person sets by dragging rows or by the keyboard, a rank per item among its siblings (design §6.28); the List's default sort |
| Hide finished, More filters | Hide finished, More filters… | Bitti olanları gizle, Diğer filtreler… | The List's Filter menu: the finished items left out; the filter card: conditions, and groups of them with “or” between (D-542) |
| Group, Sub-group | Group; Sub-group; *Group Status +1*; Grouped by Status, then Assignee | Grupla, Gruplama; Alt gruplama; *Grupla Durum +1*; Gruplama: Durum, sonra Atanan kişi | What the List is grouped by, and what cuts each of its groups (D-542). *Alt gruplama* is the choice, never *Alt grup*, one of the groups it makes |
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
| Waiting on a late item; Short of time | Waiting on a late item; Short of time | Geciken bir işi bekliyor; Zaman yetmiyor | The pills of the two reasons health says why with (plan G5, D-382): an open item waits on an overdue item of another project; the current stage (else the project) holds more estimated work than its working time. *İş*, never *görev* |
| Waiting on … (what an item waits on) | Waiting on *blocker* (*project*), *n* days late / due *day*; via *n* more | *blocker* işini bekliyor (*project*), *n* gün gecikti / son tarih *day*; *n* iş üzerinden | A project's cause: in the quiet ink, an On-track row's Why and a line under a late or at-risk row's; *projesiz* for an item in no project, *arşivde* beside an archived project |
| Board, List | Board, List | Pano, Liste | A project's views |
| A group across a Board | Stays in Ayşe Yılmaz; Raf montajı is in the Nobody group | Ayşe Yılmaz grubunda kalır; Raf montajı, Kimse grubunda | What *Sub-group* cuts a Board's columns into (D-542): a *group*, *grup*, as in the List. Never *lane* or *şerit*, which no screen says; the code says *band*, as its *lanes* are the columns |
| Discuss, Archive | Discuss, Archive | Konuş, Arşivle | *Konuş* opens or starts the item's thread |
| Sub-item | Sub-item | Alt iş | An item under an item; the template's type name is shown when it has one |
| Request ID | Request ID | İstek kimliği | The id the server gave a failed request, shown by its first nine characters for a person to quote (design §6.34) |
| Undo | Undo | Geri al | A toast's way back from the change it says |
| Blocks, Blocked by, Related | Blocks, Blocked by, Related | Engelledikleri, Engelleyenler, İlgili | The three lists of an item's Dependencies; the chips on a row say *Engellendi* (blocked) and *Engelliyor* (blocks), and the Overview's count of such items is *Engellenen işler*. Never *Engelli*, which means disabled (a person) |
| Finish anyway | Finish anyway | Yine de bitir | Finishing a blocked item, by the lead or an admin, with a reason (D-366) |
| Start, Estimate | Start, Estimate | Başlangıç, Tahmin | An item's start day and its estimate, typed as *6h* or *6 sa* and read back as *1 sa 30 dk* |
| Progress | Progress | İlerleme | Of a parent, a stage, a project |
| Comment, Follow | Comment, Follow | Yorum, Takip et | |
| Saved view | Saved view | Kayıtlı görünüm | A view type with its filters, grouping and sort kept under a name: a project's (D-377), or a workspace's over the items of all its projects (D-547) |
| Saved items | Saved | Kaydedilenler | |
| Guest | Guest | Misafir | |
