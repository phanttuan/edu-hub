import { BarChart3, BookOpenCheck, ClipboardList, ClipboardPen, ListChecks } from "lucide-react";
import type { GuideFeature } from "../types";

/** Cụm "Bài tập, kiểm tra & điểm số" — ảnh khai báo ở scripts/guide-shots/assessment.mjs */
export const ASSESSMENT: GuideFeature[] = [
  {
    slug: "create-assignment",
    cluster: "assessment",
    roles: ["teacher"],
    icon: ClipboardList,
    title: { vi: "Tạo và quản lý bài tập", en: "Create and manage assignments" },
    summary: {
      vi: "Giao bài tập trong một chủ đề: hẹn giờ mở, hạn nộp, nhận bài trễ, chọn hình thức nộp, gia hạn riêng cho từng học viên.",
      en: "Set an assignment in a topic: schedule its open time and due date, accept late work, choose submission types and extend deadlines per student.",
    },
    location: {
      vi: "Khóa học → chọn khóa học → Thêm nội dung → Bài tập",
      en: "Courses → choose a course → Add content → Assignment",
    },
    prerequisites: [
      { vi: "Bạn là giáo viên phụ trách khóa học và khóa học chưa kết thúc.", en: "You teach the course and the course has not ended." },
      { vi: "Khóa học đã có ít nhất một chủ đề để đặt bài tập vào.", en: "The course has at least one topic to put the assignment in." },
    ],
    steps: [
      {
        title: { vi: "Chọn loại hoạt động Bài tập", en: "Choose the Assignment activity" },
        body: [
          {
            vi: "Mở khóa học, bật **Chỉnh sửa** (công tắc trên thanh trên cùng hiện **Đang chỉnh sửa**), rồi bấm **Thêm nội dung** ở chủ đề muốn giao bài.",
            en: "Open the course, turn on **Edit mode** (the switch in the top bar shows **Editing on**), then click **Add content** in the topic where the work belongs.",
          },
          {
            vi: "Trong bảng chọn hoạt động, bấm thẻ **Bài tập**. Bấm **Chi tiết** dưới mỗi thẻ để đọc mô tả ngắn trước khi chọn.",
            en: "In the activity chooser, click the **Assignment** card. Click **Details** under any card to read a short description first.",
          },
        ],
        shot: {
          id: "create-assignment-1",
          alt: { vi: "Bảng chọn loại hoạt động khi thêm nội dung", en: "The activity chooser when adding content" },
          callouts: [
            { region: "tabs", text: { vi: "Lọc theo Hoạt động hoặc Tài nguyên.", en: "Filter by Activities or Resources." } },
            { region: "assign", text: { vi: "Bài tập: học viên nộp văn bản hoặc tệp.", en: "Assignment: students submit text or a file." } },
            { region: "quiz", text: { vi: "Đề kiểm tra trắc nghiệm tự chấm.", en: "Auto-graded multiple-choice quiz." } },
            { region: "details", text: { vi: "Xem mô tả ngắn của loại hoạt động.", en: "Read a short description of the type." } },
          ],
        },
      },
      {
        title: { vi: "Điền thông tin, thời gian và điểm", en: "Fill in details, schedule and score" },
        body: [
          {
            vi: "Nhập **Tên bài tập** (tối đa 255 ký tự), kiểm tra **Chủ đề** và viết yêu cầu trong **Mô tả & hướng dẫn** (có thể chèn ảnh, tệp đính kèm). Học viên chỉ thấy nội dung mô tả khi bài tập đã mở.",
            en: "Enter the **Assignment title** (up to 255 characters), check the **Topic**, and write the brief in **Instructions** (images and attachments allowed). Students only see the instructions once the assignment opens.",
          },
          {
            vi: "Đặt **Điểm tối đa** (mặc định 10, tối thiểu 0.01) — cột điểm tương ứng tự xuất hiện trong Sổ điểm. Chọn **Mở nhận bài** và **Hạn nộp**; hạn nộp phải sau thời gian mở.",
            en: "Set the **Max score** (10 by default, at least 0.01) — a matching gradebook column is created automatically. Pick **Opens at** and **Due at**; the due time must be after the open time.",
          },
        ],
        shot: {
          id: "create-assignment-2",
          alt: { vi: "Biểu mẫu soạn bài tập", en: "The assignment form" },
          callouts: [
            { region: "title", text: { vi: "Tên bài tập hiển thị trong khóa học.", en: "Title shown in the course." } },
            { region: "maxScore", text: { vi: "Thang điểm chấm, đồng bộ vào sổ điểm.", en: "Grading scale, synced to the gradebook." } },
            { region: "window", text: { vi: "Mở nhận bài và hạn nộp (tính đúng hạn).", en: "Open time and on-time due date." } },
            { region: "types", text: { vi: "Văn bản trực tuyến, tệp đính kèm hoặc cả hai.", en: "Online text, file upload, or both." } },
            { region: "late", text: { vi: "Nhận bài trễ, có thể đặt hạn chót nhận trễ.", en: "Accept late work, optionally until a cut-off." } },
            { region: "release", text: { vi: "Ẩn điểm đến khi bạn bấm Công bố điểm.", en: "Hide grades until you click Release grades." } },
            { region: "save", text: { vi: "Xuất bản ngay hoặc lưu bản nháp.", en: "Publish now or save as a draft." } },
          ],
        },
      },
      {
        title: { vi: "Chọn hình thức nộp, nộp trễ và công bố điểm", en: "Set submission types, late work and grade release" },
        body: [
          {
            vi: "Ở **Hình thức nộp**, chọn ít nhất một trong **Soạn văn bản trực tuyến** và **Đính kèm tệp**. Mỗi học viên nộp tối đa 1 tệp; nhiều tệp cần nén thành .zip.",
            en: "Under **Submission types**, tick at least one of **Online text** and **File attachment**. Each student uploads at most 1 file; multiple files must be zipped.",
          },
          {
            vi: "Đánh dấu **Cho phép nộp sau hạn** nếu vẫn nhận bài sau hạn nộp — bài đó được gắn nhãn **Nộp trễ**. Ô **Hạn chót nhận bài trễ (tùy chọn)** phải từ hạn nộp trở đi; để trống thì nhận trễ đến khi đóng bài tập.",
            en: "Tick **Accept late submissions** to keep accepting work after the due time — it is marked **Late**. The **Late cut-off time (optional)** must be on or after the due time; leave it blank to accept late work until the assignment is closed.",
          },
          {
            vi: "Đánh dấu **Công bố điểm thủ công** nếu muốn chấm xong cả lớp rồi mới cho học viên xem điểm và nhận xét.",
            en: "Tick **Manual grade release** if you want to finish grading the whole class before students see scores and feedback.",
          },
        ],
      },
      {
        title: { vi: "Lưu, xuất bản và đóng bài tập", en: "Save, publish and close" },
        body: [
          {
            vi: "Bấm **Lưu và xuất bản** để giao bài ngay: học viên trong khóa nhận thông báo và nộp được khi đến giờ mở. Bấm **Lưu bản nháp** nếu chưa muốn học viên thấy bài tập. Không thể xuất bản bài tập có hạn nộp đã qua.",
            en: "Click **Save & publish** to set the work now: enrolled students are notified and can submit once it opens. Click **Save as draft** to keep it hidden. An assignment whose due date has already passed cannot be published.",
          },
          {
            vi: "Trên trang khóa học, nút **⋮** của mỗi bài tập có **Xuất bản bài tập** (với bản nháp), **Chỉnh sửa bài tập** và **Đóng bài tập** (ngừng nhận bài, khóa chỉnh sửa). Bài đã đóng có nút **Mở lại** trên trang bài tập.",
            en: "On the course page, each assignment's **⋮** menu offers **Publish assignment** (for drafts), **Edit assignment** and **Close assignment** (stops submissions and locks editing). A closed assignment shows a **Reopen** button on its page.",
          },
        ],
        tip: {
          vi: "Bài tập đã xuất bản vẫn sửa được. Nếu đổi điểm tối đa khi đã có điểm, hệ thống hỏi **Quy đổi theo thang mới** (VD: 8/10 → 16/20) hay **Giữ nguyên điểm**.",
          en: "Published assignments can still be edited. If you change the max score after grading, you are asked to **Rescale existing scores** (e.g. 8/10 → 16/20) or **Keep scores as-is**.",
        },
      },
      {
        title: { vi: "Gia hạn riêng cho một học viên", en: "Extend the deadline for one student" },
        body: [
          {
            vi: "Mở trang bài tập, trong **Danh sách bài nộp** bấm **Gia hạn riêng** ở dòng của học viên. Nhập **Hạn nộp riêng** và/hoặc **Hạn chót nộp trễ riêng**; ô để trống sẽ dùng hạn chung. Bấm **Lưu hạn riêng** — học viên nhận thông báo về hạn mới.",
            en: "Open the assignment and, in **Student submissions**, click **Extend deadline** on the student's row. Enter a **Personal due date** and/or **Personal late cutoff**; blank fields follow the general deadline. Click **Save deadline** — the student is notified of the new deadline.",
          },
          {
            vi: "Học viên đã có hạn riêng hiện dòng **Hạn riêng** dưới tên; bấm **Sửa hạn riêng** để đổi hoặc **Bỏ hạn riêng** để quay về hạn chung.",
            en: "Students with an extension show a **Personal due** line under their name; click **Edit deadline** to change it or **Remove override** to return to the general deadline.",
          },
        ],
        shot: {
          id: "create-assignment-3",
          alt: { vi: "Hộp thoại gia hạn riêng cho học viên", en: "The personal deadline dialog" },
          callouts: [
            { region: "general", text: { vi: "Hạn chung của bài tập để đối chiếu.", en: "The assignment's general deadline." } },
            { region: "due", text: { vi: "Hạn nộp riêng của học viên này.", en: "This student's own due date." } },
            { region: "cutoff", text: { vi: "Hạn chót nhận bài trễ riêng.", en: "This student's own late cut-off." } },
            { region: "save", text: { vi: "Lưu và thông báo cho học viên.", en: "Save and notify the student." } },
          ],
        },
      },
    ],
    outcome: {
      vi: "Bài tập xuất hiện trong chủ đề với hạn nộp, điểm tối đa và số bài đã nộp; cột điểm tương ứng có trong Sổ điểm.",
      en: "The assignment appears in its topic with its due date, max score and submission count, and a matching column is added to the gradebook.",
    },
    faqs: [
      {
        q: { vi: "Học viên có thấy bài tập trước giờ mở không?", en: "Can students see the assignment before it opens?" },
        a: {
          vi: "Bài tập đã xuất bản hiện trong khóa học với trạng thái Chưa mở, nhưng phần mô tả được ẩn và học viên chưa nộp được cho đến thời điểm mở.",
          en: "A published assignment is listed as Not open yet, but its instructions stay hidden and students cannot submit until the open time.",
        },
      },
      {
        q: { vi: "Xóa bài tập thì bài nộp có mất không?", en: "What happens to submissions if I delete an assignment?" },
        a: {
          vi: "Bấm Xóa trên trang bài tập sẽ chuyển bài tập cùng bài nộp và cột điểm vào Thùng rác; bạn có thể khôi phục trong 30 ngày.",
          en: "Delete on the assignment page moves the assignment, its submissions and its gradebook column to the Trash; you can restore them within 30 days.",
        },
      },
    ],
    related: ["grade-submissions", "course-content", "gradebook", "trash"],
  },
  {
    slug: "grade-submissions",
    cluster: "assessment",
    roles: ["teacher"],
    icon: ClipboardPen,
    title: { vi: "Chấm bài và công bố điểm", en: "Grade submissions and release grades" },
    summary: {
      vi: "Xem các bài chờ chấm, chấm điểm kèm nhận xét, tải toàn bộ bài nộp dạng .zip và công bố điểm cho học viên.",
      en: "See what's waiting to be graded, score work with feedback, download all submissions as a .zip and release grades to students.",
    },
    location: {
      vi: "Thanh bên trái → Cần chấm, hoặc trang bài tập → Danh sách bài nộp",
      en: "Left sidebar → To grade, or an assignment page → Student submissions",
    },
    prerequisites: [{ vi: "Bài tập đã xuất bản và có học viên nộp bài.", en: "The assignment is published and students have submitted." }],
    steps: [
      {
        title: { vi: "Xem các bài chờ chấm", en: "See what's waiting to be graded" },
        body: [
          {
            vi: "Bấm **Cần chấm** ở thanh bên trái. Trang gom bài nộp chưa chấm của mọi khóa học bạn phụ trách, bài chờ lâu nhất lên đầu; mỗi dòng ghi số **chờ chấm** và số **nộp trễ**.",
            en: "Click **To grade** in the left sidebar. It gathers ungraded submissions from all your courses, longest wait first; each row shows the number **pending** and **late**.",
          },
          {
            vi: "Bấm mũi tên đầu dòng để xem danh sách học viên, rồi bấm **Chấm →** để mở trang chấm. Dùng ô **Khóa học** hoặc ô tìm kiếm trên cùng để lọc theo bài tập, khóa học hay tên học viên.",
            en: "Click the arrow at the start of a row to list the students, then click **Grade →** to open the grading page. Use the **Course** box or the search field at the top to filter by assignment, course or student.",
          },
        ],
        shot: {
          id: "grade-submissions-1",
          alt: { vi: "Trang Cần chấm", en: "The To grade page" },
          callouts: [
            { region: "menu", text: { vi: "Mở trang Cần chấm.", en: "Open the To grade page." } },
            { region: "search", text: { vi: "Lọc theo bài tập, khóa học, học viên.", en: "Filter by assignment, course or student." } },
            { region: "course", text: { vi: "Chỉ xem một khóa học.", en: "Show a single course." } },
            { region: "badges", text: { vi: "Số bài nộp trễ và chờ chấm.", en: "Late and pending counts." } },
            { region: "list", text: { vi: "Từng học viên đã nộp; bấm để chấm.", en: "Each submitted student; click to grade." } },
          ],
        },
      },
      {
        title: { vi: "Theo dõi bài nộp của một bài tập", en: "Review an assignment's submissions" },
        body: [
          {
            vi: "Trên trang bài tập, các ô số liệu cho biết sĩ số, đã nộp, nộp trễ, chưa nộp, đã chấm. Lọc danh sách bằng **Tất cả**, **Chưa chấm**, **Đã chấm**, **Nộp trễ**, **Chưa nộp** hoặc tìm theo tên, email.",
            en: "On the assignment page, the tiles show students, submitted, late, missing and graded counts. Filter the list with **All**, **Ungraded**, **Graded**, **Late**, **Missing**, or search by name or email.",
          },
          {
            vi: "Bài nộp sau hạn có nền vàng, nhãn **Nộp trễ** và dòng cho biết trễ bao lâu. Bấm **Xem bài làm** hoặc tên tệp để xem nhanh, **Chấm điểm** (hoặc **Sửa điểm**) để mở trang chấm. Học viên chưa nộp trực tuyến có nút **Nhập điểm** — nhập điểm sẽ khóa việc nộp trực tuyến của học viên đó.",
            en: "Late work has an amber background, a **Late** badge and a line saying how late it was. Click **View text** or the file name for a quick look, and **Grade** (or **Edit grade**) to open the grading page. Students who did not submit online have an **Enter grade** button — entering a grade locks their online submission.",
          },
        ],
        shot: {
          id: "grade-submissions-2",
          alt: { vi: "Trang bài tập với danh sách bài nộp", en: "An assignment page with its submissions" },
          callouts: [
            { region: "release", text: { vi: "Công bố điểm (khi bật công bố thủ công).", en: "Release grades (manual release only)." } },
            { region: "zip", text: { vi: "Tải mọi tệp bài nộp thành một gói .zip.", en: "Download all submitted files as one .zip." } },
            { region: "tiles", text: { vi: "Số liệu nộp bài của cả lớp.", en: "Class-wide submission figures." } },
            { region: "filters", text: { vi: "Lọc: chưa chấm, đã chấm, nộp trễ, chưa nộp.", en: "Filter: ungraded, graded, late, missing." } },
            { region: "score", text: { vi: "Bấm điểm để xem lịch sử điểm.", en: "Click a score to see its history." } },
            { region: "grade", text: { vi: "Mở trang chấm của bài nộp.", en: "Open the grading page." } },
          ],
        },
      },
      {
        title: { vi: "Chấm điểm và nhận xét", en: "Score and give feedback" },
        body: [
          {
            vi: "Trang chấm hiện bài làm văn bản và tệp đính kèm (xem trực tiếp hoặc **Tải xuống**). Nhập **Điểm** từ 0 đến điểm tối đa — hoặc bấm nút điểm nhanh 100%, 75%, 50% — và viết **Nhận xét**.",
            en: "The grading page shows the online text and the attachment (preview it or **Download**). Enter a **Score** from 0 to the max — or click a quick 100%, 75% or 50% button — and write **Feedback**.",
          },
          {
            vi: "Bấm **Lưu điểm**, hoặc **Lưu & chấm bài tiếp** để chuyển ngay sang bài chưa chấm kế tiếp. **Bài trước** / **Bài sau** và danh sách **Học viên đã nộp** giúp chuyển nhanh giữa các bài.",
            en: "Click **Save grade**, or **Save & grade next** to jump straight to the next ungraded submission. **Previous** / **Next** and the **Submitted students** list let you move between submissions.",
          },
        ],
        shot: {
          id: "grade-submissions-3",
          alt: { vi: "Trang chấm một bài nộp", en: "Grading a submission" },
          callouts: [
            { region: "nav", text: { vi: "Chuyển bài trước / sau hoặc về danh sách.", en: "Previous / next, or back to the list." } },
            { region: "work", text: { vi: "Bài làm văn bản của học viên.", en: "The student's online text." } },
            { region: "score", text: { vi: "Điểm từ 0 đến điểm tối đa.", en: "Score from 0 to the max." } },
            { region: "quick", text: { vi: "Điền nhanh 100% / 75% / 50%.", en: "Quick-fill 100% / 75% / 50%." } },
            { region: "feedback", text: { vi: "Nhận xét gửi cho học viên.", en: "Feedback for the student." } },
            { region: "history", text: { vi: "Lịch sử các lần chấm, sửa điểm.", en: "History of grades and changes." } },
            { region: "save", text: { vi: "Lưu điểm.", en: "Save the grade." } },
            { region: "next", text: { vi: "Lưu rồi mở bài chưa chấm kế tiếp.", en: "Save and open the next ungraded one." } },
          ],
        },
        tip: {
          vi: "Nếu học viên vừa nộp lại trong lúc bạn chấm, hệ thống không lưu đè mà tải bản mới nhất để bạn xem lại trước khi lưu điểm.",
          en: "If the student resubmits while you are grading, nothing is overwritten: the latest version is loaded so you can review it before saving.",
        },
      },
      {
        title: { vi: "Tải tất cả bài nộp (.zip)", en: "Download all submissions (.zip)" },
        body: [
          {
            vi: "Khi đã có bài nộp, bấm **Tải tất cả (.zip)** trên trang bài tập. Gói được tạo ở chế độ nền; khi khung **Gói bài nộp đã sẵn sàng** hiện ra, bấm **Tải gói .zip**.",
            en: "Once there are submissions, click **Download all (.zip)** on the assignment page. The archive is built in the background; when **Submissions archive is ready** appears, click **Download .zip**.",
          },
          {
            vi: "Gói tải được trong 24 giờ; tệp nào không đưa vào được sẽ ghi trong README.txt. Bấm **Tạo lại gói** nếu có bài nộp mới hoặc gói đã hết hạn.",
            en: "The archive is available for 24 hours; any file that could not be included is listed in README.txt. Click **Rebuild archive** after new submissions arrive or once it expires.",
          },
        ],
      },
      {
        title: { vi: "Công bố điểm", en: "Release grades" },
        body: [
          {
            vi: "Với bài tập bật **Công bố điểm thủ công**, điểm và nhận xét được ẩn với học viên (trang bài tập ghi **Chưa công bố điểm**). Chấm xong, bấm **Công bố điểm** rồi xác nhận.",
            en: "For assignments with **Manual grade release**, scores and feedback stay hidden from students (the page shows **Grades unreleased**). When you're done, click **Release grades** and confirm.",
          },
          {
            vi: "Học viên đã được chấm thấy điểm, nhận xét và nhận thông báo. Điểm chấm sau thời điểm này hiển thị ngay. Bài tập không bật công bố thủ công thì điểm hiện cho học viên ngay khi chấm.",
            en: "Graded students see their scores and feedback and are notified. Grades entered afterwards appear immediately. Without manual release, students see each grade as soon as it is saved.",
          },
        ],
      },
    ],
    outcome: {
      vi: "Bài đã chấm chuyển sang trạng thái Đã chấm, điểm ghi vào Sổ điểm và (sau khi công bố, nếu có) hiện cho học viên cùng nhận xét.",
      en: "Graded work is marked Graded, the score is recorded in the gradebook and — once released, if required — shown to the student with your feedback.",
    },
    faqs: [
      {
        q: { vi: "Làm sao để học viên nộp lại sau khi đã chấm?", en: "How can a student resubmit after grading?" },
        a: {
          vi: "Trên trang chấm, bấm Bỏ chấm (cho nộp lại): điểm và nhận xét bị xóa và học viên nộp lại được nếu còn hạn.",
          en: "On the grading page, click Clear grade (allow resubmit): the score and feedback are removed and the student can resubmit while the deadline allows.",
        },
      },
      {
        q: { vi: "Hệ thống tính nộp trễ thế nào?", en: "How is late work determined?" },
        a: {
          vi: "Bài nộp sau hạn nộp (hoặc hạn riêng của học viên) được gắn nhãn Nộp trễ. Bài tập không cho nộp sau hạn thì học viên không nộp được nữa khi qua hạn.",
          en: "Work submitted after the due date (or the student's personal deadline) is marked Late. If late work isn't allowed, students can no longer submit once the deadline passes.",
        },
      },
    ],
    related: ["create-assignment", "gradebook", "notifications"],
  },
  {
    slug: "create-quiz",
    cluster: "assessment",
    roles: ["teacher"],
    icon: ListChecks,
    title: { vi: "Tạo đề kiểm tra trắc nghiệm", en: "Create a multiple-choice quiz" },
    summary: {
      vi: "Soạn đề từ ngân hàng câu hỏi, đặt giờ mở/đóng, thời lượng, số lượt, cách tính điểm và thời điểm hiện đáp án; hệ thống tự nộp và tự chấm.",
      en: "Build a quiz from your question bank, set open/close times, time limit, attempts, grading method and answer review; attempts are auto-submitted and auto-graded.",
    },
    location: {
      vi: "Khóa học → chọn khóa học → Thêm nội dung → Đề kiểm tra",
      en: "Courses → choose a course → Add content → Quiz",
    },
    prerequisites: [
      { vi: "Bạn là giáo viên phụ trách khóa học và khóa học chưa kết thúc.", en: "You teach the course and the course has not ended." },
      { vi: "Nên chuẩn bị sẵn câu hỏi trong Ngân hàng câu hỏi (cũng có thể tạo ngay khi soạn đề).", en: "Ideally, have questions ready in the Question bank (you can also create them while building the quiz)." },
    ],
    steps: [
      {
        title: { vi: "Đặt thời gian, thời lượng và số lượt", en: "Set the schedule, time limit and attempts" },
        body: [
          {
            vi: "Bấm **Thêm nội dung** ở chủ đề, chọn **Đề kiểm tra**. Ở thẻ **Cấu hình**, nhập **Tên đề kiểm tra**, chọn **Chủ đề**, viết **Hướng dẫn làm bài**.",
            en: "Click **Add content** in a topic and choose **Quiz**. On the **Settings** tab, enter the **Quiz title**, pick the **Topic** and write the **Instructions**.",
          },
          {
            vi: "Chọn **Mở nhận bài** và **Hạn đóng đề** (sau giờ mở; sau hạn đóng không bắt đầu được lượt mới). **Thời lượng (phút)** mặc định 45, từ 1 đến 1440 phút, để trống nếu không giới hạn. **Số lượt tối đa** từ 1 đến 100.",
            en: "Pick **Opens at** and **Closes at** (after the open time; no new attempts can start after closing). **Time limit (minutes)** defaults to 45, from 1 to 1440, or leave it blank for untimed attempts. **Max attempts** is 1 to 100.",
          },
          {
            vi: "Khi cho làm từ 2 lượt, chọn **Cách tính điểm**: **Điểm cao nhất**, **Lượt gần nhất** hoặc **Điểm trung bình**. Đổi cách tính sau này, sổ điểm tự cập nhật lại.",
            en: "With 2 or more attempts, choose a **Grading method**: **Highest score**, **Latest attempt** or **Average score**. If you change it later, the gradebook updates automatically.",
          },
        ],
        shot: {
          id: "create-quiz-1",
          alt: { vi: "Thẻ Cấu hình của đề kiểm tra", en: "The quiz Settings tab" },
          callouts: [
            { region: "tabs", text: { vi: "Cấu hình đề và danh sách câu hỏi.", en: "Quiz settings and question list." } },
            { region: "title", text: { vi: "Tên đề hiển thị cho học viên.", en: "Quiz title shown to students." } },
            { region: "window", text: { vi: "Giờ mở và hạn đóng đề.", en: "Open and close times." } },
            { region: "duration", text: { vi: "Thời lượng mỗi lượt; trống = không giới hạn.", en: "Time per attempt; blank = untimed." } },
            { region: "attempts", text: { vi: "Số lượt mỗi học viên được làm.", en: "Attempts allowed per student." } },
            { region: "grading", text: { vi: "Lượt nào được tính vào sổ điểm.", en: "Which attempt counts in the gradebook." } },
            { region: "shuffle", text: { vi: "Trộn thứ tự câu hỏi, đáp án mỗi lượt.", en: "Shuffle questions and choices per attempt." } },
            { region: "review", text: { vi: "Tính điểm, xem lại bài, hiện đáp án.", en: "Scoring, response review, answer reveal." } },
          ],
        },
      },
      {
        title: { vi: "Trộn đề, chấm điểm và xem lại bài", en: "Shuffling, scoring and review" },
        body: [
          {
            vi: "Ở **Trộn đề**, đánh dấu **Trộn thứ tự câu hỏi** và/hoặc **Trộn thứ tự đáp án** — mỗi lượt làm nhận thứ tự riêng.",
            en: "Under **Randomization**, tick **Shuffle question order** and/or **Shuffle choices within questions** — each attempt gets its own order.",
          },
          {
            vi: "Giữ **Đưa điểm vào sổ điểm** để tạo cột điểm khi xuất bản (bỏ chọn với bài tự luyện, khảo sát). **Cho xem lại bài làm đã nộp** cho học viên xem lại lựa chọn của mình. **Thời điểm hiện đáp án đúng**: **Không hiện đáp án**, **Sau lượt làm cuối cùng** hoặc **Sau khi đóng đề** (nên chọn để tránh lộ đáp án khi lớp đang làm).",
            en: "Keep **Include in gradebook** to create a gradebook column on publishing (untick it for practice or surveys). **Allow students to review their responses** lets them see their choices. **Show correct answers**: **Never show answers**, **After final attempt** or **After quiz closes** (recommended so answers don't leak while the class is still working).",
          },
        ],
      },
      {
        title: { vi: "Chọn câu hỏi từ ngân hàng", en: "Pick questions from the bank" },
        body: [
          {
            vi: "Chuyển sang thẻ **Câu hỏi**. Trong **Ngân hàng câu hỏi**, lọc theo bộ câu hỏi hoặc tìm theo nội dung, rồi bấm **Thêm vào đề** ở từng câu. Câu đã thêm hiện ở phần **Câu hỏi trong đề**, nơi bạn sửa **Điểm** từng câu và xem **Tổng điểm**.",
            en: "Switch to the **Questions** tab. In the **Question bank**, filter by question set or search the text, then click **Add to quiz** on each question. Added questions appear under **Quiz questions**, where you can change each question's **Points** and see the **Total points**.",
          },
          {
            vi: "Bấm **Tạo câu hỏi mới** để soạn câu một đáp án hoặc nhiều đáp án ngay tại đây; câu mới được lưu vào ngân hàng. Câu hỏi được chép vào đề khi thêm, nên sửa ngân hàng sau đó không làm thay đổi đề hiện có.",
            en: "Click **New question** to write a single- or multiple-answer question on the spot; it is saved to your bank. Questions are copied into the quiz when added, so later bank edits don't change existing quizzes.",
          },
        ],
        shot: {
          id: "create-quiz-2",
          alt: { vi: "Thẻ Câu hỏi: chọn câu từ ngân hàng", en: "The Questions tab: picking from the bank" },
          callouts: [
            { region: "chosen", text: { vi: "Số câu và tổng điểm của đề.", en: "Question count and total points." } },
            { region: "create", text: { vi: "Soạn câu mới (lưu vào ngân hàng).", en: "Write a new question (saved to the bank)." } },
            { region: "points", text: { vi: "Điểm của câu trong đề này.", en: "Points for this question in the quiz." } },
            { region: "set", text: { vi: "Lọc ngân hàng theo bộ câu hỏi.", en: "Filter the bank by question set." } },
            { region: "search", text: { vi: "Tìm theo nội dung câu hỏi.", en: "Search question text." } },
            { region: "add", text: { vi: "Thêm câu vào đề.", en: "Add the question to the quiz." } },
            { region: "publish", text: { vi: "Xuất bản đề hoặc lưu bản nháp.", en: "Publish or save as a draft." } },
          ],
        },
        warning: {
          vi: "Sau khi xuất bản, danh sách câu hỏi và điểm bị khóa; bạn chỉ còn sửa được thời gian, số lượt, trộn đề và chế độ xem đáp án. Đề chưa có lượt làm nào có thể **Gỡ công bố** để về bản nháp.",
          en: "After publishing, the questions and points are locked; you can still change the schedule, attempts, shuffling and review settings. A quiz with no attempts yet can be **Unpublished** back to draft.",
        },
      },
      {
        title: { vi: "Xuất bản đề", en: "Publish the quiz" },
        body: [
          {
            vi: "Bấm **Lưu và xuất bản** (đề cần ít nhất 1 câu hỏi) hoặc **Lưu bản nháp** để ẩn với học viên. Khi xuất bản, tổng điểm đề được đồng bộ vào Sổ điểm (nếu bật tính điểm).",
            en: "Click **Save & publish** (the quiz needs at least 1 question) or **Save as draft** to keep it hidden. On publishing, the quiz total is synced to the gradebook (if scoring is on).",
          },
          {
            vi: "Mỗi lượt có hạn chót là thời điểm sớm hơn giữa (giờ bắt đầu + thời lượng) và hạn đóng đề. Hết giờ, lượt được **tự động nộp** — kể cả khi học viên đã rời trang — và được **chấm ngay**. Câu nhiều đáp án chỉ được điểm khi chọn đúng toàn bộ đáp án đúng.",
            en: "Each attempt ends at whichever comes first: start time + time limit, or the quiz close time. When time is up the attempt is **submitted automatically** — even if the student left the page — and **graded instantly**. Multiple-answer questions score only when exactly all correct options are selected.",
          },
        ],
      },
      {
        title: { vi: "Ngoại lệ cho từng học viên", en: "Per-student accommodations" },
        body: [
          {
            vi: "Mở đề kiểm tra, ở cột **Ngoại lệ** của học viên bấm **Quản lý**. Nhập **Thêm lượt** (0–20), **Thêm phút** (0–1440, chỉ khi đề có giới hạn thời gian) và/hoặc **Hạn riêng**, rồi bấm **Lưu ngoại lệ**. Lượt đang làm dở được nới hạn ngay.",
            en: "Open the quiz and click **Manage** in the student's **Override** column. Enter **Extra attempts** (0–20), **Extra minutes** (0–1440, only for timed quizzes) and/or a **Personal close time**, then click **Save override**. An attempt in progress is extended immediately.",
          },
          {
            vi: "Trong danh sách **Các lượt đã làm**, bấm **Hủy lượt** để xóa một lượt đã nộp và hoàn lại lượt cho học viên (VD: sự cố mất mạng); điểm sổ được tính lại từ các lượt còn lại.",
            en: "Under **Recorded attempts**, click **Void attempt** to delete a submitted attempt and refund it (e.g. after a network drop); the gradebook score is recalculated from the remaining attempts.",
          },
        ],
        shot: {
          id: "create-quiz-3",
          alt: { vi: "Hộp thoại ngoại lệ của một học viên", en: "The accommodations dialog for a student" },
          callouts: [
            { region: "attempts", text: { vi: "Cấp thêm lượt làm (0–20).", en: "Grant extra attempts (0–20)." } },
            { region: "minutes", text: { vi: "Cộng thêm phút mỗi lượt (0–1440).", en: "Add minutes per attempt (0–1440)." } },
            { region: "due", text: { vi: "Hạn đóng đề riêng cho học viên.", en: "A personal close time." } },
            { region: "history", text: { vi: "Các lượt đã làm; Hủy lượt để hoàn lượt.", en: "Recorded attempts; void one to refund it." } },
            { region: "save", text: { vi: "Lưu ngoại lệ.", en: "Save the override." } },
          ],
        },
      },
    ],
    outcome: {
      vi: "Đề hiện trong chủ đề với hạn đóng, số câu và số học viên đã làm; điểm từng lượt được chấm tự động và ghi vào Sổ điểm theo cách tính đã chọn.",
      en: "The quiz appears in its topic with its close time, question count and attempt count; every attempt is auto-graded and recorded in the gradebook using your grading method.",
    },
    faqs: [
      {
        q: { vi: "Đổi đáp án sai sau khi học viên đã làm được không?", en: "Can I fix a wrong answer key after students have taken the quiz?" },
        a: {
          vi: "Được. Trên trang đề, bấm biểu tượng cờ lê cạnh câu hỏi để Chấm lại: Đổi đáp án đúng, Cho trọn điểm tất cả hoặc Loại câu khỏi đề. Mọi lượt đã nộp được chấm lại; điểm đã sửa tay trong Sổ điểm được giữ nguyên.",
          en: "Yes. On the quiz page, click the wrench next to the question to Regrade: Change answer key, Award full credit to all, or Drop question. All submitted attempts are re-scored; manual gradebook overrides are kept.",
        },
      },
      {
        q: { vi: "Đóng đề sớm thì lượt đang làm thế nào?", en: "What happens to attempts in progress if I close the quiz early?" },
        a: {
          vi: "Chọn Đóng đề kiểm tra trong menu ⋮ của đề: đề ngừng nhận lượt mới và mọi lượt đang làm được nộp ngay. Chỉ mở lại được nếu chưa có lượt nào bị chốt do đóng đề.",
          en: "Use Close quiz in the quiz's ⋮ menu: no new attempts can start and every attempt in progress is submitted at once. Reopening is only allowed if no attempts were force-submitted.",
        },
      },
    ],
    related: ["question-bank", "quiz-analysis", "gradebook", "take-quiz"],
  },
  {
    slug: "quiz-analysis",
    cluster: "assessment",
    roles: ["teacher"],
    icon: BarChart3,
    title: { vi: "Kết quả và phân tích đề kiểm tra", en: "Quiz results and item analysis" },
    summary: {
      vi: "Xem điểm từng học viên, mở lại bài làm của một lượt và đánh giá chất lượng câu hỏi qua độ khó, độ phân biệt và tỉ lệ chọn từng phương án.",
      en: "See each student's score, open a single attempt, and judge question quality through difficulty, discrimination and option selection rates.",
    },
    location: {
      vi: "Khóa học → chọn đề kiểm tra → Phân tích đề",
      en: "Courses → open a quiz → Item analysis",
    },
    prerequisites: [{ vi: "Đề kiểm tra đã xuất bản và có học viên nộp bài.", en: "The quiz is published and students have submitted attempts." }],
    steps: [
      {
        title: { vi: "Xem kết quả theo học viên", en: "View results by student" },
        body: [
          {
            vi: "Bấm tên đề kiểm tra trong khóa học. Các ô số liệu cho biết sĩ số, **Đã làm**, **Đang làm**, **Chưa làm** và **Điểm TB**. Bảng **Kết quả theo học viên** ghi **Số lượt**, điểm **Cao nhất**, **Gần nhất** và **Điểm sổ** (điểm đang tính vào sổ theo cách tính của đề).",
            en: "Click the quiz title in the course. The tiles show students, **Attempted**, **In progress**, **Not attempted** and **Avg score**. The **Student results** table lists **Attempts**, the **Highest** and **Latest** scores, and the **Recorded** score (what counts in the gradebook under the quiz's grading method).",
          },
          {
            vi: "Bấm vào điểm sổ để xem lịch sử điểm. Ở thẻ **Câu hỏi trong đề**, biểu tượng cờ lê cạnh mỗi câu dùng để chấm lại câu đó.",
            en: "Click a recorded score to see its history. In **Quiz questions**, the wrench next to each question lets you regrade it.",
          },
        ],
        shot: {
          id: "quiz-analysis-1",
          alt: { vi: "Trang kết quả đề kiểm tra của giáo viên", en: "The instructor's quiz results page" },
          callouts: [
            { region: "analyze", text: { vi: "Mở trang Phân tích đề.", en: "Open Item analysis." } },
            { region: "tiles", text: { vi: "Tình hình làm bài và điểm trung bình.", en: "Participation and average score." } },
            { region: "filters", text: { vi: "Lọc: đã làm, đang làm, chưa làm.", en: "Filter: attempted, in progress, not attempted." } },
            { region: "attempt", text: { vi: "Mở bài làm của từng lượt.", en: "Open a single attempt." } },
            { region: "manage", text: { vi: "Ngoại lệ: thêm lượt, thêm giờ, hạn riêng.", en: "Overrides: attempts, time, close date." } },
            { region: "regrade", text: { vi: "Chấm lại một câu hỏi.", en: "Regrade a question." } },
          ],
        },
      },
      {
        title: { vi: "Đọc chỉ số phân tích đề", en: "Read the item analysis" },
        body: [
          {
            vi: "Bấm **Phân tích đề**. Phân tích dùng lượt làm đầu tiên của mỗi học viên và cần ít nhất 5 học viên nộp bài. Phần đầu trang có điểm trung bình, trung vị, độ lệch chuẩn, **Độ tin cậy của đề** (KR-20 hoặc Cronbach's alpha, từ 0,7 là chấp nhận được) và biểu đồ **Phân bố điểm** (bấm **Xem dạng bảng** để xem số liệu).",
            en: "Click **Item analysis**. It uses each student's first attempt and needs at least 5 submissions. The top shows the mean, median, standard deviation, **Quiz reliability** (KR-20 or Cronbach's alpha; 0.7+ is acceptable) and the **Score distribution** chart (click **Show as table** for the figures).",
          },
          {
            vi: "Ở **Chi tiết từng câu**: **Làm đúng** là độ khó (tỉ lệ trả lời đúng); **Độ phân biệt** (−1 đến 1, cần từ 20 bài nộp) so sánh nhóm điểm cao và nhóm điểm thấp; **Tương quan điểm–câu** từ 0,3 là tốt, dưới 0,2 là phân biệt kém. Thanh dưới mỗi câu cho biết tỉ lệ học viên chọn từng phương án, đáp án đúng có dấu tích.",
            en: "In **Question breakdown**: **Correct rate** is the difficulty (share answering correctly); **Discrimination** (−1 to 1, needs 20+ submissions) compares top and bottom scorers; an **Item–total correlation** of 0.3+ is good, below 0.2 is weak. The bars under each question show how often each option was picked; the correct one is ticked.",
          },
        ],
        shot: {
          id: "quiz-analysis-2",
          alt: { vi: "Trang phân tích đề kiểm tra", en: "The item analysis page" },
          callouts: [
            { region: "tiles", text: { vi: "Số bài nộp, tỉ lệ đúng, số câu cần xem lại.", en: "Submissions, mean correct rate, flagged items." } },
            { region: "reliability", text: { vi: "Độ tin cậy của đề (từ 0,7 là ổn).", en: "Reliability (0.7+ is acceptable)." } },
            { region: "distribution", text: { vi: "Phân bố tổng điểm của lớp.", en: "Distribution of total scores." } },
            { region: "ai", text: { vi: "Gợi ý AI cho các câu bất thường.", en: "AI advice on flagged items." } },
            { region: "filter", text: { vi: "Chỉ xem câu cần xem lại hoặc tất cả.", en: "Flagged items only, or all." } },
            { region: "metrics", text: { vi: "Tỉ lệ đúng, độ phân biệt, tương quan.", en: "Correct rate, discrimination, correlation." } },
          ],
        },
        tip: {
          vi: "Câu bị gắn cờ khi: **Quá khó** (dưới 30% làm đúng), **Phân biệt ngược** hoặc **Phân biệt thấp**, **Dễ chọn nhầm** (một phương án sai được chọn nhiều hơn đáp án đúng); **Khá dễ** (trên 90%) chỉ để tham khảo. Phân biệt ngược thường do nhầm đáp án — hãy kiểm tra rồi chấm lại nếu cần.",
          en: "Items are flagged as **Too hard** (under 30% correct), **Negative discrimination** or **Low discrimination**, or **Strong distractor** (a wrong option picked more than the right one); **Easy** (over 90%) is informational. Negative discrimination often means a key error — check it and regrade if needed.",
        },
      },
      {
        title: { vi: "Xem bài làm của một học viên", en: "View a student's attempt" },
        body: [
          {
            vi: "Trên trang kết quả, bấm nút có biểu tượng con mắt và số lượt ở cột **Các lượt**. Trang **Bài làm** hiện từng câu với phương án **Học viên chọn**, đáp án đúng/sai và phần giải thích (nếu có).",
            en: "On the results page, click the eye button with the attempt number in the **Review** column. The **Attempt** page shows each question with the **Student's pick**, correct/incorrect marks and the explanation (if any).",
          },
          {
            vi: "Khung **Tổng kết** bên phải cho biết điểm, giờ bắt đầu, giờ nộp, thời gian làm và bản đồ câu đúng/sai; bấm số câu để nhảy tới câu đó. Bấm **Về bảng kết quả** để quay lại.",
            en: "The **Summary** panel shows the score, start and submit times, time taken and a right/wrong map; click a number to jump to that question. Click **Back to results** to return.",
          },
        ],
        shot: {
          id: "quiz-analysis-3",
          alt: { vi: "Bài làm một lượt của học viên", en: "A student's attempt" },
          callouts: [
            { region: "hero", text: { vi: "Học viên và lượt đang xem.", en: "The student and attempt shown." } },
            { region: "question", text: { vi: "Từng câu: đúng/sai và điểm đạt.", en: "Each question: right/wrong and points." } },
            { region: "pick", text: { vi: "Phương án học viên đã chọn.", en: "The option the student picked." } },
            { region: "summary", text: { vi: "Điểm, thời gian và bản đồ câu.", en: "Score, timing and question map." } },
            { region: "back", text: { vi: "Về bảng kết quả.", en: "Back to the results table." } },
          ],
        },
      },
    ],
    faqs: [
      {
        q: { vi: "Vì sao trang phân tích báo chưa đủ dữ liệu?", en: "Why does the analysis say there isn't enough data?" },
        a: {
          vi: "Cần tối thiểu 5 học viên nộp bài mới phân tích; độ phân biệt cần từ 20 bài nộp, trước đó cột này hiện dấu —.",
          en: "At least 5 students must submit before analysis runs; discrimination needs 20 submissions and shows — until then.",
        },
      },
      {
        q: { vi: "Gợi ý AI có tự sửa đề không?", en: "Does the AI advice change my quiz?" },
        a: {
          vi: "Không. Nhận gợi ý AI chỉ giải thích nguyên nhân khả dĩ cho các câu bị gắn cờ và trừ vào hạn mức AI trong ngày; bạn tự quyết định có chấm lại hay sửa câu hỏi.",
          en: "No. Get AI advice only explains likely causes for flagged items and uses your daily AI quota; you decide whether to regrade or edit questions.",
        },
      },
    ],
    related: ["create-quiz", "question-bank", "gradebook", "learning-analysis"],
  },
  {
    slug: "gradebook",
    cluster: "assessment",
    roles: ["teacher"],
    icon: BookOpenCheck,
    title: { vi: "Sổ điểm khóa học", en: "Course gradebook" },
    summary: {
      vi: "Xem và nhập điểm cả lớp, đặt trọng số bài tập/kiểm tra, xem lịch sử sửa điểm, cho 0 bài thiếu và xuất sổ điểm ra Excel.",
      en: "View and enter grades for the class, set assignment/quiz weights, review grade history, zero out missing work and export to Excel.",
    },
    location: { vi: "Khóa học → chọn khóa học → thẻ Sổ điểm", en: "Courses → choose a course → Gradebook tab" },
    prerequisites: [
      { vi: "Khóa học đã có bài tập hoặc đề kiểm tra tính điểm được xuất bản (cột điểm tự tạo khi xuất bản).", en: "The course has published graded assignments or quizzes (columns are created automatically on publishing)." },
    ],
    steps: [
      {
        title: { vi: "Mở sổ điểm", en: "Open the gradebook" },
        body: [
          {
            vi: "Mở khóa học và chọn thẻ **Sổ điểm**. Các cột được nhóm theo **Bài tập** và **Đề kiểm tra** kèm trọng số; cột **∑ Điểm tổng kết** (thang 10) ở bên phải và dòng **Trung bình lớp** ở cuối bảng.",
            en: "Open the course and choose the **Gradebook** tab. Columns are grouped into **Assignments** and **Quizzes** with their weights; **∑ Final score** (out of 10) is on the right and the **Class average** row is at the bottom.",
          },
          {
            vi: "Ô **Chờ chấm** là bài đã nộp chưa chấm, ô **Thiếu** là bài quá hạn chưa có điểm. Tìm học viên theo tên/email, lọc nhóm đầu điểm hoặc đánh dấu **Chờ chấm** để chỉ xem học viên còn bài chưa chấm.",
            en: "**Pending** cells are submitted but ungraded; **Missing** cells are past due with no grade. Search students by name or email, filter grade categories, or tick **Needs grading** to see only students with ungraded work.",
          },
        ],
        shot: {
          id: "gradebook-1",
          alt: { vi: "Sổ điểm khóa học", en: "The course gradebook" },
          callouts: [
            { region: "tab", text: { vi: "Thẻ Sổ điểm của khóa học.", en: "The course's Gradebook tab." } },
            { region: "filters", text: { vi: "Lọc nhóm: bài tập hoặc đề kiểm tra.", en: "Filter: assignments or quizzes." } },
            { region: "config", text: { vi: "Trọng số và cách tính điểm.", en: "Weights and aggregation." } },
            { region: "export", text: { vi: "Xuất sổ điểm ra CSV hoặc Excel.", en: "Export to CSV or Excel." } },
            { region: "fillZero", text: { vi: "Cho 0 điểm bài thiếu của cột này.", en: "Give 0 for missing work in this column." } },
            { region: "cell", text: { vi: "Ô điểm: gõ để nhập, nút bên phải mở chi tiết.", en: "Grade cell: type to enter; button opens details." } },
            { region: "final", text: { vi: "Điểm tổng kết thang 10.", en: "Final score out of 10." } },
          ],
        },
      },
      {
        title: { vi: "Đặt trọng số và cách tính điểm", en: "Set weights and aggregation" },
        body: [
          {
            vi: "Bấm **Cách tính điểm**. Nhập **Bài tập (%)** và **Đề kiểm tra (%)** (hoặc chọn nhanh 50/50, 40/60, 30/70); tổng bắt buộc bằng đúng 100%.",
            en: "Click **Grading setup**. Enter **Assignments (%)** and **Quizzes (%)** (or pick a 50/50, 40/60 or 30/70 preset); they must add up to exactly 100%.",
          },
          {
            vi: "Chọn **Cách gộp điểm trong nhóm**: **Trung bình tỉ lệ** (các bài ngang nhau) hoặc **Theo tổng điểm** (bài nhiều điểm nặng hơn). Đánh dấu **Bài quá hạn / đã đóng chưa có điểm tính 0** để có điểm chính thức (bài thiếu = 0) bên cạnh điểm tạm tính; học viên còn hạn riêng chưa bị tính 0. Bấm **Lưu cấu hình**.",
            en: "Choose the **Category aggregation**: **Equal weight** (average of percentages) or **Natural points** (higher-point items weigh more). Tick **Count past-due / closed missing work as 0** to get an official score (missing = 0) next to the provisional one; students with active extensions aren't zeroed. Click **Save settings**.",
          },
        ],
        shot: {
          id: "gradebook-2",
          alt: { vi: "Hộp thoại cách tính điểm khóa học", en: "The course grading setup dialog" },
          callouts: [
            { region: "presets", text: { vi: "Tỉ lệ chọn nhanh.", en: "Quick presets." } },
            { region: "weights", text: { vi: "Trọng số bài tập và đề kiểm tra.", en: "Assignment and quiz weights." } },
            { region: "total", text: { vi: "Tổng phải bằng 100%.", en: "Must total 100%." } },
            { region: "aggregation", text: { vi: "Cách gộp điểm trong mỗi nhóm.", en: "How each category is combined." } },
            { region: "missing", text: { vi: "Tính 0 cho bài quá hạn chưa có điểm.", en: "Count missing past-due work as 0." } },
            { region: "save", text: { vi: "Lưu và tính lại sổ điểm.", en: "Save and recalculate." } },
          ],
        },
      },
      {
        title: { vi: "Nhập, sửa điểm và xem lịch sử", en: "Enter or edit a grade and view history" },
        body: [
          {
            vi: "Nhập nhanh: chọn ô, gõ điểm rồi **Enter** để lưu và xuống dòng; **Tab** sang cột kế, **Esc** hủy. Bấm nút bên phải ô (hoặc **Alt+Enter**) để mở hộp thoại **Sửa điểm**.",
            en: "Quick entry: select a cell, type the grade and press **Enter** to save and move down; **Tab** moves across, **Esc** cancels. Click the button on the right of a cell (or press **Alt+Enter**) to open **Edit grade**.",
          },
          {
            vi: "Trong hộp thoại, nhập **Điểm mới** (nút −/+ đổi 0,25 điểm, có nút **0** và **Tối đa**), sửa **Nhận xét** (học viên nhìn thấy) và ghi **Lý do chỉnh sửa** (lưu vào lịch sử). Phần **Lịch sử điểm** liệt kê mọi lần chấm, sửa kèm người sửa và thời gian. Bấm **Lưu điểm**, hoặc **Xóa điểm** để xóa (lịch sử vẫn giữ).",
            en: "In the dialog, enter the **New score** (−/+ change it by 0.25; **0** and **Max** buttons are available), edit the **Feedback** (visible to the student) and add a **Reason for change** (saved in history). **Grade history** lists every grade and change with who made it and when. Click **Save grade**, or **Delete grade** to remove it (history is kept).",
          },
        ],
        shot: {
          id: "gradebook-3",
          alt: { vi: "Hộp thoại sửa điểm kèm lịch sử", en: "The edit grade dialog with history" },
          callouts: [
            { region: "current", text: { vi: "Điểm hiện tại, cách chấm và thời điểm.", en: "Current score, method and time." } },
            { region: "score", text: { vi: "Điểm mới (0 đến điểm tối đa).", en: "New score (0 to max)." } },
            { region: "feedback", text: { vi: "Nhận xét học viên nhìn thấy.", en: "Feedback visible to the student." } },
            { region: "reason", text: { vi: "Lý do sửa, lưu vào lịch sử.", en: "Reason, saved to history." } },
            { region: "history", text: { vi: "Lịch sử chấm và sửa điểm.", en: "Grade and change history." } },
            { region: "remove", text: { vi: "Xóa điểm (lịch sử vẫn giữ).", en: "Delete the grade (history kept)." } },
            { region: "save", text: { vi: "Lưu điểm mới.", en: "Save the new grade." } },
          ],
        },
        warning: {
          vi: "Sửa điểm đề kiểm tra trong sổ điểm sẽ ghi đè điểm tự động và giữ nguyên kể cả khi học viên làm thêm lượt. Dùng **Khôi phục điểm tự động** để quay lại điểm tính từ các lượt làm.",
          en: "Editing a quiz grade in the gradebook overrides the automatic score and stays fixed even if the student takes more attempts. Use **Restore automatic score** to go back to the attempt-based score.",
        },
      },
      {
        title: { vi: "Cho 0 bài thiếu và xuất Excel", en: "Zero missing work and export to Excel" },
        body: [
          {
            vi: "Ở tiêu đề cột có học viên quá hạn chưa nộp, bấm **Cho 0 bài thiếu** rồi xác nhận **Cho 0 điểm**. Bài đang chờ chấm và học viên còn hạn riêng được bỏ qua.",
            en: "In the header of a column with past-due missing work, click **Zero missing** and confirm with **Assign 0**. Pending submissions and students with active extensions are skipped.",
          },
          {
            vi: "Bấm **Xuất Excel** để tải sổ điểm dạng .xlsx, hoặc **Xuất CSV** để tải tệp CSV.",
            en: "Click **Export Excel** to download the gradebook as .xlsx, or **Export CSV** for a CSV file.",
          },
        ],
      },
    ],
    outcome: {
      vi: "Sổ điểm phản ánh điểm mới nhất của cả lớp, điểm tổng kết được tính theo trọng số đã đặt và mọi lần sửa đều được lưu vào lịch sử.",
      en: "The gradebook shows the class's latest grades, final scores follow your weights, and every change is recorded in grade history.",
    },
    faqs: [
      {
        q: { vi: "Vì sao điểm tổng kết có nhãn Chuẩn hóa 100%?", en: "Why does a final score say Normalized 100%?" },
        a: {
          vi: "Khi một nhóm (bài tập hoặc đề kiểm tra) chưa có điểm nào, nhóm còn lại được tính như chiếm 100% để điểm tổng kết không bị kéo xuống.",
          en: "When one category (assignments or quizzes) has no grades yet, the other is treated as 100% so the final score isn't dragged down.",
        },
      },
      {
        q: { vi: "Học viên có thấy cột của bài tập chưa công bố điểm không?", en: "Do students see columns whose grades aren't released?" },
        a: {
          vi: "Không. Cột của bài tập bật công bố điểm thủ công có nhãn Chưa công bố và chỉ hiện với học viên sau khi bạn bấm Công bố điểm.",
          en: "No. Columns for assignments with manual release are marked Unreleased and only appear to students after you click Release grades.",
        },
      },
    ],
    related: ["grade-submissions", "create-assignment", "create-quiz", "grades-and-todo"],
  },
];
