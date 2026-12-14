import { Award, BookOpen, KeyRound, ListChecks, Send } from "lucide-react";
import type { GuideFeature } from "../types";

/** Cụm "Học tập" (học viên) — ảnh khai báo ở scripts/guide-shots/learning.mjs */
export const LEARNING: GuideFeature[] = [
  {
    slug: "join-course",
    cluster: "learning",
    roles: ["student"],
    icon: KeyRound,
    title: { vi: "Tham gia và rời khóa học", en: "Join or leave a course" },
    summary: {
      vi: "Vào lớp bằng mã khóa học do giáo viên cung cấp, và tự rời khóa học khi không còn theo học.",
      en: "Enroll with the course code your instructor gives you, and leave a course when you no longer take it.",
    },
    location: { vi: "Thanh bên trái → Khóa học → Tham gia khóa học", en: "Left sidebar → Courses → Join course" },
    prerequisites: [
      { vi: "Đã đăng nhập bằng tài khoản học viên.", en: "You are signed in with a student account." },
      { vi: "Mã khóa học (6–12 ký tự) do giáo viên gửi cho lớp.", en: "The course code (6–12 characters) your instructor shared with the class." },
    ],
    steps: [
      {
        title: { vi: "Mở hộp thoại tham gia", en: "Open the join dialog" },
        body: [
          {
            vi: "Bấm **Khóa học** ở thanh bên trái, sau đó bấm **Tham gia khóa học** ở góc trên bên phải. Khi bạn chưa có khóa học nào, có thể bấm **Tham gia bằng mã** ngay giữa trang (hoặc **Tham gia khóa học** trên trang Tổng quan).",
            en: "Click **Courses** in the left sidebar, then **Join course** in the top-right corner. If you have no courses yet, you can also click **Join with code** in the middle of the page (or **Join course** on the Overview page).",
          },
        ],
        shot: {
          id: "join-course-1",
          alt: { vi: "Trang Khóa học của tôi khi chưa tham gia khóa nào", en: "The My Courses page before joining any course" },
          callouts: [
            { region: "menu", text: { vi: "Mục Khóa học: danh sách khóa bạn đang học.", en: "Courses: the list of courses you take." } },
            { region: "join", text: { vi: "Mở hộp thoại nhập mã khóa học.", en: "Opens the course code dialog." } },
            { region: "empty", text: { vi: "Lối tắt khi danh sách còn trống.", en: "Shortcut while your list is empty." } },
          ],
        },
      },
      {
        title: { vi: "Nhập mã khóa học", en: "Enter the course code" },
        body: [
          {
            vi: "Gõ mã vào ô **Mã khóa học**. Mã không phân biệt hoa thường (hệ thống tự đổi sang chữ in hoa) và không chứa khoảng trắng. Bấm **Tham gia ngay**.",
            en: "Type the code into **Course code**. Codes are case-insensitive (they are converted to uppercase) and contain no spaces. Click **Join now**.",
          },
          {
            vi: "Nếu mã hợp lệ, hệ thống báo **Đã tham gia khóa học** và khóa học xuất hiện ngay trong danh sách; giáo viên phụ trách nhận được thông báo có học viên mới.",
            en: "If the code is valid you see **Joined course** and the course appears in your list right away; the instructor is notified that a new student joined.",
          },
        ],
        shot: {
          id: "join-course-2",
          alt: { vi: "Hộp thoại Tham gia khóa học", en: "The Join a course dialog" },
          callouts: [
            { region: "hint", text: { vi: "Mã do giáo viên cung cấp.", en: "The code comes from your instructor." } },
            { region: "code", text: { vi: "Ô nhập mã, 6–12 ký tự.", en: "Code field, 6–12 characters." } },
            { region: "format", text: { vi: "Không phân biệt hoa thường, không có khoảng trắng.", en: "Case-insensitive, no spaces." } },
            { region: "submit", text: { vi: "Gửi mã để vào lớp.", en: "Submit the code to enroll." } },
            { region: "cancel", text: { vi: "Đóng hộp thoại, không tham gia.", en: "Close without joining." } },
          ],
        },
        warning: {
          vi: "Mã bị từ chối khi: không tồn tại, khóa học đã kết thúc hoặc đã lưu trữ, giáo viên đang tạm ngừng nhận học viên, bạn đã là thành viên, hoặc bạn từng bị giáo viên gỡ khỏi khóa học. Thông báo lỗi hiện ngay trong hộp thoại.",
          en: "A code is rejected when it does not exist, the course has ended or is archived, the instructor has paused enrollment, you are already a member, or the instructor removed you from that course. The error appears inside the dialog.",
        },
      },
      {
        title: { vi: "Rời khóa học (khi cần)", en: "Leave a course (if needed)" },
        body: [
          {
            vi: "Mở trang khóa học, bấm **Rời khóa học** dưới ảnh bìa rồi xác nhận **Rời khóa học** trong hộp thoại. Bạn được đưa về danh sách khóa học và không còn xem được nội dung khóa đó.",
            en: "Open the course page, click **Leave course** below the banner and confirm with **Leave course** in the dialog. You return to your course list and can no longer open that course.",
          },
          {
            vi: "Bài nộp và điểm số trước đây vẫn được giữ. Khóa học đã lưu trữ không có nút này.",
            en: "Your past submissions and grades are kept. Archived courses do not show this button.",
          },
        ],
        shot: {
          id: "join-course-3",
          alt: { vi: "Hộp thoại xác nhận rời khóa học", en: "The leave-course confirmation dialog" },
          callouts: [
            { region: "message", text: { vi: "Bài nộp và điểm vẫn được giữ lại.", en: "Submissions and grades are kept." } },
            { region: "confirm", text: { vi: "Xác nhận rời khóa học.", en: "Confirm leaving." } },
            { region: "cancel", text: { vi: "Ở lại khóa học.", en: "Stay in the course." } },
          ],
        },
      },
    ],
    outcome: {
      vi: "Khóa học mới hiện trong mục Khóa học và trên trang Tổng quan; bài tập, đề kiểm tra của khóa được đưa vào Việc cần làm.",
      en: "The new course shows under Courses and on the Overview page; its assignments and quizzes are added to your To-do list.",
    },
    faqs: [
      {
        q: { vi: "Tôi lỡ rời khóa học, có vào lại được không?", en: "I left a course by mistake. Can I rejoin?" },
        a: {
          vi: "Được — nhập lại mã khóa học như lần đầu, miễn là khóa còn mở nhận học viên. Nếu bạn bị giáo viên gỡ khỏi lớp thì không tự vào lại được; hãy liên hệ giáo viên để được thêm lại.",
          en: "Yes — enter the course code again, as long as the course still accepts students. If the instructor removed you, you cannot rejoin yourself; ask the instructor to add you back.",
        },
      },
      {
        q: { vi: "Giáo viên vừa đổi mã khóa học?", en: "The instructor changed the course code?" },
        a: {
          vi: "Mã cũ hết hiệu lực ngay khi giáo viên đổi mã. Học viên đã ở trong lớp không bị ảnh hưởng; người mới cần dùng mã mới.",
          en: "The old code stops working as soon as it is changed. Students already enrolled are unaffected; newcomers need the new code.",
        },
      },
    ],
    related: ["study-materials", "grades-and-todo", "manage-members"],
  },
  {
    slug: "study-materials",
    cluster: "learning",
    roles: ["student"],
    icon: BookOpen,
    title: { vi: "Học theo chủ đề và theo dõi tiến độ", en: "Study by topic and track progress" },
    summary: {
      vi: "Mở trang nội dung, tệp, thư mục và liên kết trong từng chủ đề, đánh dấu đã học xong và theo dõi phần trăm hoàn thành khóa học.",
      en: "Open pages, files, folders and links in each topic, mark them complete and follow your course completion percentage.",
    },
    location: { vi: "Khóa học → chọn khóa học → tab Nội dung", en: "Courses → choose a course → Content tab" },
    prerequisites: [{ vi: "Đã tham gia khóa học.", en: "You are enrolled in the course." }],
    steps: [
      {
        title: { vi: "Vào trang khóa học", en: "Open the course page" },
        body: [
          {
            vi: "Ở mục **Khóa học**, bấm vào thẻ khóa học hoặc **Vào học**. Tab **Nội dung** hiển thị thông báo chung của lớp và các chủ đề theo thứ tự giáo viên sắp xếp.",
            en: "Under **Courses**, click a course card or its **Open course** link. The **Content** tab shows class announcements and the topics in the order your instructor set.",
          },
          {
            vi: "Dùng ô tìm kiếm phía trên để lọc chủ đề, hoạt động theo tên, hoặc bấm biểu tượng mục lục ở góc trái để nhảy nhanh tới một chủ đề.",
            en: "Use the search box at the top to filter topics and activities by name, or click the outline icon on the left to jump to a topic.",
          },
        ],
        shot: {
          id: "study-materials-1",
          alt: { vi: "Trang khóa học của học viên", en: "A course page as a student" },
          callouts: [
            { region: "outline", text: { vi: "Mục lục khóa học: nhảy nhanh tới chủ đề.", en: "Course outline: jump to a topic." } },
            { region: "search", text: { vi: "Tìm chủ đề, hoạt động trong khóa.", en: "Search topics and activities." } },
            { region: "progress", text: { vi: "Tiến độ hoàn thành khóa học của bạn.", en: "Your completion progress." } },
            { region: "stats", text: { vi: "Số chủ đề, học liệu và số mục đã hoàn thành.", en: "Topics, items and how many you completed." } },
            { region: "tabs", text: { vi: "Nội dung, Thành viên, Điểm số của bạn.", en: "Content, Members and your Grades." } },
            { region: "leave", text: { vi: "Rời khóa học.", en: "Leave the course." } },
          ],
        },
      },
      {
        title: { vi: "Mở học liệu và đánh dấu hoàn thành", en: "Open materials and mark them complete" },
        body: [
          {
            vi: "Mỗi chủ đề liệt kê học liệu (**Trang nội dung**, **Tệp tài liệu**, **Thư mục**, **Liên kết ngoài**) cùng bài tập và đề kiểm tra. Bấm vào tên mục để mở; liên kết ngoài có thể mở thẳng bằng đường dẫn bên dưới tên.",
            en: "Each topic lists materials (**Page**, **File**, **Folder**, **External link**) together with assignments and quizzes. Click an item's title to open it; an external link can also be opened directly from the URL under its title.",
          },
          {
            vi: "Học xong một học liệu, bấm **Đánh dấu hoàn thành** ở cuối dòng. Nút chuyển thành **Đã hoàn thành**; bấm lại nếu muốn bỏ đánh dấu. Bài tập và đề kiểm tra không cần đánh dấu: hệ thống tự tính khi bạn nộp bài hoặc làm đề.",
            en: "When you finish a material, click **Mark complete** at the end of its row. It turns into **Completed**; click again to undo. Assignments and quizzes need no marking: they count automatically once you submit or attempt them.",
          },
        ],
        shot: {
          id: "study-materials-2",
          alt: { vi: "Một chủ đề với các loại học liệu và hoạt động", en: "A topic with different materials and activities" },
          callouts: [
            { region: "page", text: { vi: "Trang nội dung: bài đọc soạn trực tiếp.", en: "Page: reading written in the course." } },
            { region: "file", text: { vi: "Tệp tài liệu, kèm dung lượng và định dạng.", en: "File, with size and format." } },
            { region: "folder", text: { vi: "Thư mục gồm nhiều tệp.", en: "Folder holding several files." } },
            { region: "link", text: { vi: "Liên kết ngoài, mở ở tab mới.", en: "External link, opens in a new tab." } },
            { region: "markDone", text: { vi: "Đánh dấu đã học xong học liệu.", en: "Mark the material as done." } },
            { region: "done", text: { vi: "Đã hoàn thành; bấm lại để bỏ đánh dấu.", en: "Completed; click again to undo." } },
            { region: "activity", text: { vi: "Trạng thái bài tập / đề kiểm tra của bạn.", en: "Your status on an assignment or quiz." } },
          ],
        },
      },
      {
        title: { vi: "Xem tài liệu và chuyển sang mục tiếp theo", en: "View the material and move on" },
        body: [
          {
            vi: "Trang học liệu hiển thị theo loại: trang nội dung có **Mục lục trang**; tệp hiển thị xem trực tiếp khi định dạng hỗ trợ, nếu không thì dùng **Mở trình xem** hoặc **Tải xuống**; thư mục có **Danh sách tệp** với nút xem, tải từng tệp và **Tải tất cả**; liên kết có nút **Mở liên kết**.",
            en: "Each material page adapts to its type: pages have **On this page**; files preview inline when the format allows, otherwise use **Open viewer** or **Download**; folders list **Folder files** with preview, per-file download and **Download all**; links have an **Open link** button.",
          },
          {
            vi: "Nút **Đánh dấu hoàn thành** cũng có trên ảnh bìa của trang học liệu. Dùng **Hoạt động trước** / **Hoạt động tiếp theo** ở cuối trang để học lần lượt.",
            en: "The **Mark complete** button is also on the material's banner. Use **Previous activity** / **Next activity** at the bottom to go through the course in order.",
          },
        ],
        shot: {
          id: "study-materials-3",
          alt: { vi: "Trang học liệu dạng thư mục", en: "A folder material page" },
          callouts: [
            { region: "stats", text: { vi: "Số tệp, dung lượng, ngày cập nhật.", en: "File count, size and last update." } },
            { region: "complete", text: { vi: "Đánh dấu / bỏ đánh dấu hoàn thành.", en: "Mark complete or undo." } },
            { region: "status", text: { vi: "Tiến độ của bạn với học liệu này.", en: "Your progress on this material." } },
            { region: "preview", text: { vi: "Xem trực tiếp tệp.", en: "Preview the file." } },
            { region: "download", text: { vi: "Tải tệp về máy.", en: "Download the file." } },
            { region: "downloadAll", text: { vi: "Tải toàn bộ tệp trong thư mục.", en: "Download every file in the folder." } },
            { region: "next", text: { vi: "Sang hoạt động tiếp theo.", en: "Go to the next activity." } },
          ],
        },
        tip: {
          vi: "Tiến độ khóa học = số học liệu đã đánh dấu hoàn thành + bài tập đã nộp + đề kiểm tra đã làm, chia cho tổng số mục. Ghi chú dạng văn bản trong chủ đề không tính vào tiến độ.",
          en: "Course progress = materials marked complete + assignments submitted + quizzes attempted, divided by the total number of items. Text notes inside a topic do not count.",
        },
      },
    ],
    outcome: {
      vi: "Phần trăm tiến độ cập nhật ngay trên trang khóa học, thẻ khóa học trong mục Khóa học và trang Tổng quan.",
      en: "Your progress percentage updates on the course page, the course card under Courses and the Overview page.",
    },
    faqs: [
      {
        q: { vi: "Vì sao không bấm được Đánh dấu hoàn thành?", en: "Why can't I click Mark complete?" },
        a: {
          vi: "Khóa học đã được giáo viên lưu trữ thì chỉ còn chế độ xem: bạn vẫn đọc được nội dung và điểm số nhưng không đổi được tiến độ.",
          en: "When the instructor archives a course it becomes read-only: you can still read the content and grades, but progress can no longer change.",
        },
      },
      {
        q: { vi: "Khóa học đã kết thúc thì sao?", en: "What if the course has ended?" },
        a: {
          vi: "Trang khóa học hiện dải thông báo Khóa học đã kết thúc; bạn vẫn xem lại được nội dung, bài làm và điểm số.",
          en: "The course page shows a Course has ended banner; you can still review materials, submissions and grades.",
        },
      },
    ],
    related: ["join-course", "submit-assignment", "take-quiz"],
  },
  {
    slug: "submit-assignment",
    cluster: "learning",
    roles: ["student"],
    icon: Send,
    title: { vi: "Nộp bài tập", en: "Submit an assignment" },
    summary: {
      vi: "Nộp bài bằng văn bản và/hoặc tệp đính kèm, theo dõi hạn nộp, nộp trễ, sửa bài khi còn hạn và xem điểm, nhận xét sau khi giáo viên chấm.",
      en: "Submit online text and/or a file, keep track of the deadline and late rules, edit while allowed, and see your grade and feedback once graded.",
    },
    location: { vi: "Khóa học → chọn khóa học → chọn bài tập", en: "Courses → choose a course → choose an assignment" },
    prerequisites: [
      { vi: "Đã tham gia khóa học và bài tập đã đến thời gian mở nộp bài.", en: "You are enrolled and the assignment is open for submissions." },
    ],
    steps: [
      {
        title: { vi: "Xem yêu cầu và thời hạn", en: "Check the instructions and deadline" },
        body: [
          {
            vi: "Mở bài tập từ trang khóa học hoặc từ **Việc cần làm**. Đọc **Mô tả & hướng dẫn**, rồi xem thẻ **Trạng thái nộp bài** (hạn nộp, thời gian còn lại) và **Thông tin bài tập** (hình thức nộp, chính sách **Nộp trễ**).",
            en: "Open the assignment from the course page or from **To-do**. Read the **Instructions**, then check the **Submission status** card (due date, time remaining) and **Assignment details** (submission type, **Late policy**).",
          },
          {
            vi: "Nếu giáo viên gia hạn riêng cho bạn, hạn nộp có nhãn **Hạn riêng** và mọi thời hạn hiển thị đều theo hạn riêng đó. Bấm **Nộp bài** để mở trang soạn bài.",
            en: "If your instructor gave you an extension, the due date carries a **Personal deadline** tag and every deadline shown follows it. Click **Submit work** to open the submission page.",
          },
        ],
        shot: {
          id: "submit-assignment-1",
          alt: { vi: "Trang bài tập chưa nộp", en: "An assignment not yet submitted" },
          callouts: [
            { region: "stats", text: { vi: "Hạn nộp, điểm tối đa, hình thức nộp.", en: "Due date, max score, submission type." } },
            { region: "status", text: { vi: "Bài tập đang nhận bài hay đã đóng.", en: "Whether submissions are open." } },
            { region: "state", text: { vi: "Trạng thái bài nộp của bạn.", en: "Your submission status." } },
            { region: "remaining", text: { vi: "Thời gian còn lại tới hạn nộp.", en: "Time left until the deadline." } },
            { region: "submit", text: { vi: "Mở trang nộp bài.", en: "Open the submission page." } },
            { region: "late", text: { vi: "Có nhận bài nộp trễ hay không.", en: "Whether late work is accepted." } },
            { region: "rules", text: { vi: "Quy định về tệp nộp.", en: "File rules." } },
          ],
        },
      },
      {
        title: { vi: "Soạn bài và nộp", en: "Write your answer and submit" },
        body: [
          {
            vi: "Tùy cách giáo viên thiết lập, nhập **Nội dung bài làm** trong trình soạn thảo (hỗ trợ tiêu đề, danh sách, bảng, khối mã, liên kết) và/hoặc kéo thả **Tệp bài làm** vào ô đính kèm. Cần có ít nhất phần văn bản hoặc tệp.",
            en: "Depending on the assignment, write **Your response** in the editor (headings, lists, tables, code blocks, links) and/or drop a **Submission file** into the upload box. You need at least the text or a file.",
          },
          {
            vi: "Mỗi lần chỉ đính kèm **1 tệp** — nhiều tệp hãy nén thành .zip. Dung lượng tối đa hiển thị ngay dưới ô tải lên; tệp thực thi và mã kịch bản (.exe, .bat, .js, .html…) bị chặn. Bấm **Nộp bài** để gửi.",
            en: "Attach **1 file** per submission — zip multiple files together. The size limit is shown under the upload box; executable and script files (.exe, .bat, .js, .html…) are blocked. Click **Submit work** to send.",
          },
        ],
        shot: {
          id: "submit-assignment-2",
          alt: { vi: "Trang soạn bài nộp", en: "The submission page" },
          callouts: [
            { region: "text", text: { vi: "Bài làm dạng văn bản.", en: "Online text answer." } },
            { region: "file", text: { vi: "Kéo thả hoặc chọn 1 tệp bài làm.", en: "Drop or pick one file." } },
            { region: "deadline", text: { vi: "Hạn nộp và chính sách nộp trễ.", en: "Due date and late policy." } },
            { region: "unsaved", badge: "right", text: { vi: "Nhắc khi còn thay đổi chưa nộp.", en: "Reminds you of unsaved changes." } },
            { region: "submit", text: { vi: "Gửi bài nộp.", en: "Send your submission." } },
          ],
        },
        warning: {
          vi: "Sau hạn nộp, bài chỉ được nhận nếu giáo viên cho phép nộp trễ (và chưa qua hạn chót nộp trễ). Khi đó hệ thống hỏi xác nhận và ghi nhận bài là **Nộp trễ**.",
          en: "After the due date, work is only accepted if late submissions are allowed (and the late cutoff has not passed). You are asked to confirm and the work is marked **Late**.",
        },
      },
      {
        title: { vi: "Sửa hoặc gỡ bài khi còn hạn", en: "Edit or remove your work while allowed" },
        body: [
          {
            vi: "Khi bài tập còn nhận bài và chưa được chấm, trang bài tập có **Sửa bài nộp** và **Gỡ bài nộp**. Lưu chỉnh sửa sẽ thay bản cũ và cập nhật lại thời gian nộp; gỡ bài xóa văn bản, tệp đã nộp và đưa trạng thái về chưa nộp.",
            en: "While the assignment is open and not yet graded, the page offers **Edit submission** and **Remove submission**. Saving an edit replaces the previous version and updates the submission time; removing deletes your text and file and resets the status to not submitted.",
          },
        ],
        shot: {
          id: "submit-assignment-3",
          alt: { vi: "Bài đã nộp, còn được sửa", en: "A submitted assignment that can still be edited" },
          callouts: [
            { region: "state", text: { vi: "Bài đã nộp, chờ chấm.", en: "Submitted, awaiting grading." } },
            { region: "cutoff", text: { vi: "Hạn chót nhận bài nộp trễ.", en: "Late submission cutoff." } },
            { region: "file", text: { vi: "Tệp đã nộp: xem hoặc tải lại.", en: "Submitted file: preview or download." } },
            { region: "edit", text: { vi: "Sửa bài nộp.", en: "Edit your submission." } },
            { region: "remove", text: { vi: "Gỡ bài nộp để nộp lại từ đầu.", en: "Remove it to start over." } },
          ],
        },
        tip: {
          vi: "Nếu đã qua hạn nộp, lưu chỉnh sửa hoặc nộp lại sau khi gỡ sẽ bị tính là nộp trễ.",
          en: "Once the due date has passed, saving an edit or resubmitting after removal counts as late.",
        },
      },
      {
        title: { vi: "Xem điểm và nhận xét", en: "See your grade and feedback" },
        body: [
          {
            vi: "Sau khi giáo viên chấm, dòng **Chấm điểm** hiện điểm của bạn kèm nút **Lịch sử điểm**, dòng **Nhận xét** hiện lời nhận xét. Bài đã chấm không còn sửa hoặc gỡ được.",
            en: "Once graded, the **Grading status** row shows your score with a **Grade history** button and the **Feedback** row shows the instructor's comments. Graded work can no longer be edited or removed.",
          },
          {
            vi: "Nếu giáo viên chọn công bố điểm thủ công, bạn sẽ thấy **Giáo viên sẽ công bố điểm sau** cho tới khi điểm được công bố.",
            en: "If the instructor releases grades manually, you see **Grades will be released by your instructor** until the grades are released.",
          },
        ],
        shot: {
          id: "submit-assignment-4",
          alt: { vi: "Bài tập đã chấm và công bố điểm", en: "A graded assignment with released grade" },
          callouts: [
            { region: "grade", text: { vi: "Điểm của bạn trên điểm tối đa.", en: "Your score out of the maximum." } },
            { region: "history", text: { vi: "Xem các lần thay đổi điểm.", en: "See how the score changed." } },
            { region: "feedback", text: { vi: "Nhận xét của giáo viên.", en: "Instructor feedback." } },
            { region: "locked", text: { vi: "Bài đã chấm thì không sửa được nữa.", en: "Graded work is locked." } },
          ],
        },
      },
    ],
    outcome: {
      vi: "Bài nộp được ghi nhận kèm thời gian nộp, bài tập rời khỏi danh sách Việc cần làm và được tính vào tiến độ khóa học.",
      en: "Your submission is recorded with its timestamp, leaves the To-do list and counts toward your course progress.",
    },
    faqs: [
      {
        q: { vi: "Vì sao trang báo Hiện không thể nộp bài?", en: "Why does it say submissions are unavailable?" },
        a: {
          vi: "Bài tập chưa đến giờ mở, đã quá hạn mà không cho nộp trễ, đã qua hạn chót nộp trễ, đã bị giáo viên đóng, khóa học đã kết thúc / lưu trữ, hoặc bài đã có điểm. Lý do cụ thể hiển thị ngay trên trang.",
          en: "The assignment is not open yet, is past due without late submissions, is past the late cutoff, was closed by the instructor, the course has ended or is archived, or your work already has a grade. The exact reason is shown on the page.",
        },
      },
      {
        q: { vi: "Tôi cần thêm thời gian?", en: "I need more time?" },
        a: {
          vi: "Liên hệ giáo viên: giáo viên có thể gia hạn riêng cho bạn. Hạn mới hiển thị với nhãn Hạn riêng và bạn nhận được thông báo.",
          en: "Contact your instructor, who can give you a personal extension. The new deadline shows a Personal deadline tag and you are notified.",
        },
      },
    ],
    related: ["grades-and-todo", "study-materials", "create-assignment", "grade-submissions"],
  },
  {
    slug: "take-quiz",
    cluster: "learning",
    roles: ["student"],
    icon: ListChecks,
    title: { vi: "Làm bài kiểm tra trắc nghiệm", en: "Take a multiple-choice quiz" },
    summary: {
      vi: "Bắt đầu lượt làm bài, trả lời trong thời gian cho phép (đáp án được lưu tự động), nộp bài và xem lại kết quả theo cách giáo viên cho phép.",
      en: "Start an attempt, answer within the time limit with answers saved automatically, submit, and review your result as your instructor allows.",
    },
    location: { vi: "Khóa học → chọn khóa học → chọn đề kiểm tra", en: "Courses → choose a course → choose a quiz" },
    prerequisites: [{ vi: "Đề kiểm tra đang mở và bạn còn lượt làm bài.", en: "The quiz is open and you have attempts left." }],
    steps: [
      {
        title: { vi: "Đọc thông tin đề", en: "Read the quiz details" },
        body: [
          {
            vi: "Mở đề kiểm tra. Thẻ **Thông tin đề** cho biết **Hạn đóng**, **Thời lượng** mỗi lượt, **Số lượt**, cách **Tính điểm** khi làm nhiều lượt (điểm cao nhất, lượt gần nhất hoặc trung bình các lượt), và khi nào được xem **Đáp án**.",
            en: "Open the quiz. **Quiz details** shows when it **Closes**, the **Time limit** per attempt, the number of **Attempts**, the **Grading method** for multiple attempts (highest, latest or average) and when **Correct answers** are shown.",
          },
          {
            vi: "Bấm **Bắt đầu làm bài** (hoặc **Làm lại** nếu đã làm trước đó). Dòng bên dưới nút cho biết số lượt còn lại và hạn đóng đề.",
            en: "Click **Start quiz** (or **Retake quiz** if you have attempted it before). The line under the button shows attempts left and the closing time.",
          },
        ],
        shot: {
          id: "take-quiz-1",
          alt: { vi: "Trang đề kiểm tra trước khi làm bài", en: "A quiz page before starting" },
          callouts: [
            { region: "stats", text: { vi: "Hạn đóng, số câu, thời lượng, số lượt.", en: "Close time, questions, time limit, attempts." } },
            { region: "start", text: { vi: "Bắt đầu một lượt làm bài.", en: "Start an attempt." } },
            { region: "left", text: { vi: "Số lượt còn lại và hạn đóng đề.", en: "Attempts left and closing time." } },
            { region: "attempts", text: { vi: "Tổng số lượt được làm.", en: "Total attempts allowed." } },
            { region: "grading", text: { vi: "Cách tính điểm khi làm nhiều lượt.", en: "How multiple attempts are scored." } },
            { region: "answers", text: { vi: "Khi nào đáp án đúng được công bố.", en: "When correct answers are revealed." } },
          ],
        },
      },
      {
        title: { vi: "Xác nhận bắt đầu", en: "Confirm the start" },
        body: [
          {
            vi: "Hộp thoại **Bắt đầu làm bài?** nhắc thời lượng (hết giờ hệ thống tự nộp) và đây là lượt thứ mấy của bạn. Nếu đề sắp đóng, hộp thoại báo bạn chỉ còn ít thời gian hơn thời lượng chuẩn. Bấm **Bắt đầu** để vào làm bài — đồng hồ bắt đầu chạy từ lúc này.",
            en: "The **Start quiz attempt?** dialog reminds you of the time limit (the attempt auto-submits when time runs out) and which attempt this is. If the quiz closes soon, it warns that you have less time than the normal limit. Click **Start** — the clock starts now.",
          },
        ],
        shot: {
          id: "take-quiz-2",
          alt: { vi: "Hộp thoại xác nhận bắt đầu làm bài", en: "The start attempt confirmation" },
          callouts: [
            { region: "message", text: { vi: "Thời lượng và số thứ tự lượt làm.", en: "Time limit and attempt number." } },
            { region: "confirm", text: { vi: "Bắt đầu tính giờ và vào làm bài.", en: "Start the clock and begin." } },
            { region: "cancel", text: { vi: "Chưa làm lúc này.", en: "Not now." } },
          ],
        },
      },
      {
        title: { vi: "Trả lời và nộp bài", en: "Answer and submit" },
        body: [
          {
            vi: "Chọn đáp án cho từng câu (câu **Chọn 1 đáp án** hoặc **Chọn nhiều đáp án**). Đáp án được lưu tự động ngay sau mỗi lần chọn; trạng thái lưu hiển thị dưới bảng **Tiến độ**. Bấm **Đánh dấu** để đánh dấu câu cần xem lại, và bấm số câu trong bảng **Tiến độ** để nhảy tới câu đó.",
            en: "Pick answers for each question (**Select 1 answer** or **Select all that apply**). Your answers are saved automatically after each change; the save status shows under the **Progress** panel. Click **Flag** to mark a question for review, and click a number in **Progress** to jump to it.",
          },
          {
            vi: "Bấm **Nộp bài** và xác nhận. Hộp thoại nhắc số câu chưa trả lời và số câu đang đánh dấu; sau khi nộp, lượt làm không sửa được nữa.",
            en: "Click **Submit quiz** and confirm. The dialog tells you how many questions are unanswered or flagged; after submitting, the attempt can no longer be changed.",
          },
        ],
        shot: {
          id: "take-quiz-3",
          alt: { vi: "Màn hình đang làm bài kiểm tra", en: "A quiz attempt in progress" },
          callouts: [
            { region: "status", text: { vi: "Thời gian còn lại của lượt làm.", en: "Time left in this attempt." } },
            { region: "question", text: { vi: "Chọn đáp án; được lưu ngay.", en: "Pick answers; saved right away." } },
            { region: "flag", text: { vi: "Đánh dấu câu cần xem lại.", en: "Flag the question for review." } },
            { region: "nav", text: { vi: "Nhảy tới câu bất kỳ.", en: "Jump to any question." } },
            { region: "autosave", text: { vi: "Trạng thái tự động lưu.", en: "Autosave status." } },
            { region: "submit", text: { vi: "Nộp bài khi làm xong.", en: "Submit when you are done." } },
          ],
        },
        warning: {
          vi: "Đồng hồ vẫn chạy khi bạn rời trang hoặc đóng trình duyệt. Hết giờ (hoặc tới hạn đóng đề), hệ thống tự nộp các đáp án đã lưu. Mỗi lượt kết thúc ở thời điểm sớm hơn giữa \"bắt đầu + thời lượng\" và hạn đóng đề.",
          en: "The clock keeps running if you leave the page or close the browser. When time runs out (or the quiz closes), your saved answers are submitted automatically. Each attempt ends at the earlier of \"start + time limit\" and the quiz closing time.",
        },
        tip: {
          vi: "Mất mạng giữa chừng? Đáp án được giữ tạm trên thiết bị và tự đồng bộ khi có mạng lại. Đừng đóng trang cho tới khi thấy trạng thái Đã lưu. Muốn làm tiếp một lượt dở, mở lại đề và bấm Tiếp tục làm bài.",
          en: "Lost connection? Your answers are kept on the device and sync when you are back online. Keep the tab open until you see Saved. To resume an unfinished attempt, reopen the quiz and click Resume attempt.",
        },
      },
      {
        title: { vi: "Xem điểm và xem lại bài", en: "See your score and review" },
        body: [
          {
            vi: "Sau khi nộp, bảng **Lượt làm bài của bạn** liệt kê từng lượt với thời gian, điểm và nút **Xem kết quả**. Điểm của đề (theo cách tính điểm của giáo viên) hiện trên ảnh bìa.",
            en: "After submitting, **Your attempts** lists every attempt with its times, score and a **View result** button. The quiz score (using the instructor's grading method) appears on the banner.",
          },
        ],
        shot: {
          id: "take-quiz-4",
          alt: { vi: "Đề kiểm tra đã làm, có bảng các lượt", en: "A completed quiz with the attempts table" },
          callouts: [
            { region: "score", text: { vi: "Điểm của bạn cho đề này.", en: "Your score for this quiz." } },
            { region: "table", text: { vi: "Các lượt đã làm và điểm từng lượt.", en: "Your attempts and their scores." } },
            { region: "result", text: { vi: "Mở chi tiết một lượt.", en: "Open an attempt's details." } },
            { region: "closed", text: { vi: "Lý do không làm thêm được.", en: "Why no more attempts are possible." } },
            { region: "review", text: { vi: "Được xem lại lựa chọn hay chỉ xem điểm.", en: "Review selections or score only." } },
          ],
        },
      },
      {
        title: { vi: "Đọc kết quả chi tiết", en: "Read the detailed result" },
        body: [
          {
            vi: "Trang **Kết quả làm bài** hiển thị theo cách giáo viên cho phép: xem lại lựa chọn của bạn (nhãn **Bạn chọn**), đáp án đúng kèm **Giải thích** khi đáp án đã được công bố, hoặc chỉ tổng điểm. Đáp án đúng có thể không bao giờ công bố, công bố sau lượt làm cuối cùng của bạn, hoặc sau khi đề đóng.",
            en: "The **Quiz result** page shows what your instructor allows: your own selections (tagged **Your pick**), the correct answers with an **Explanation** once answers are released, or only your total score. Correct answers may never be shown, shown after your final attempt, or shown after the quiz closes.",
          },
        ],
        shot: {
          id: "take-quiz-5",
          alt: { vi: "Trang kết quả một lượt làm bài", en: "The result page of an attempt" },
          callouts: [
            { region: "score", text: { vi: "Lượt làm, thời gian nộp, điểm.", en: "Attempt, submit time, score." } },
            { region: "status", text: { vi: "Số câu đúng (khi đáp án đã mở).", en: "Correct count (once answers are open)." } },
            { region: "question", text: { vi: "Từng câu với đáp án đúng / sai.", en: "Each question, right or wrong." } },
            { region: "pick", text: { vi: "Lựa chọn của bạn.", en: "Your selection." } },
            { region: "summary", text: { vi: "Tổng kết và lối nhảy tới từng câu.", en: "Summary and jump to questions." } },
          ],
        },
      },
    ],
    outcome: {
      vi: "Điểm của đề được ghi vào bảng điểm khóa học và trang Điểm số; đề rời khỏi Việc cần làm.",
      en: "The quiz score goes into your course grades and the Grades page; the quiz leaves your To-do list.",
    },
    faqs: [
      {
        q: { vi: "Làm nhiều lượt thì điểm nào được tính?", en: "Which score counts with several attempts?" },
        a: {
          vi: "Tùy cách tính điểm giáo viên chọn và được ghi trong Thông tin đề: điểm cao nhất, lượt gần nhất hoặc trung bình các lượt.",
          en: "It depends on the grading method shown in Quiz details: highest score, latest attempt or average of attempts.",
        },
      },
      {
        q: { vi: "Tôi có thêm lượt hoặc thêm giờ riêng?", en: "I was given extra attempts or time?" },
        a: {
          vi: "Khi giáo viên cấp ngoại lệ, trang đề hiện dòng Ngoại lệ riêng cho bạn (thêm lượt, thêm phút mỗi lượt hoặc hạn riêng) và số lượt, thời lượng được tính theo đó.",
          en: "When your instructor grants an exception, the quiz page shows Personal accommodations (extra attempts, extra minutes per attempt or a personal close time) and your attempts and time use them.",
        },
      },
    ],
    related: ["grades-and-todo", "study-materials", "create-quiz"],
  },
  {
    slug: "grades-and-todo",
    cluster: "learning",
    roles: ["student"],
    icon: Award,
    title: { vi: "Tổng quan, việc cần làm và điểm số", en: "Overview, to-do and grades" },
    summary: {
      vi: "Theo dõi việc sắp đến hạn, bài còn thiếu và điểm số của mọi khóa học trên trang Tổng quan, Việc cần làm và Điểm số.",
      en: "Follow upcoming work, missing items and grades across all your courses on the Overview, To-do and Grades pages.",
    },
    location: { vi: "Thanh bên trái → Tổng quan / Việc cần làm / Điểm số", en: "Left sidebar → Overview / To-do / Grades" },
    prerequisites: [{ vi: "Đã tham gia ít nhất một khóa học.", en: "You are enrolled in at least one course." }],
    steps: [
      {
        title: { vi: "Xem nhanh trên trang Tổng quan", en: "Get the big picture on Overview" },
        body: [
          {
            vi: "Trang **Tổng quan** mở ngay sau khi đăng nhập. Hàng thẻ trên cùng cho biết số khóa học, **Tiến độ bài học**, số **Bài tập & kiểm tra** đã xong và số sự kiện trong 7 ngày tới.",
            en: "**Overview** opens right after you sign in. The top tiles show your courses, **Lesson progress**, **Completed work** and events in the next 7 days.",
          },
          {
            vi: "Bên dưới là **Việc cần làm** (bấm **Xem tất cả** để mở trang đầy đủ), **Điểm mới nhận** kèm điểm trung bình, và **Chưa nộp quá hạn** khi bạn còn bài thiếu.",
            en: "Below are **To-do** (click **View all** for the full page), **Recent grades** with your average, and **Missing work** when you have overdue items.",
          },
        ],
        shot: {
          id: "grades-and-todo-1",
          alt: { vi: "Trang Tổng quan của học viên", en: "The student Overview page" },
          callouts: [
            { region: "stats", text: { vi: "Số liệu nhanh về khóa học và tiến độ.", en: "Quick figures on courses and progress." } },
            { region: "todo", text: { vi: "Việc sắp đến hạn gần nhất.", en: "Work due soonest." } },
            { region: "grades", text: { vi: "Điểm mới nhận và điểm trung bình.", en: "Latest grades and your average." } },
            { region: "missing", text: { vi: "Bài đã hết hạn mà chưa nộp.", en: "Past-due work not submitted." } },
          ],
        },
      },
      {
        title: { vi: "Lên kế hoạch với Việc cần làm", en: "Plan with To-do" },
        body: [
          {
            vi: "Trang **Việc cần làm** gom bài tập chưa nộp và đề kiểm tra chưa làm của mọi khóa học, sắp theo hạn gần nhất. Nhãn bên phải cho biết số ngày còn lại, **Chưa mở**, **Đang làm** (đề có lượt dở) hoặc **Quá hạn · nộp trễ tới …** khi bài còn nhận nộp trễ. Lọc theo **Khóa học** hoặc gõ tên vào ô tìm kiếm phía trên.",
            en: "**To-do** gathers unsubmitted assignments and pending quizzes from all courses, sorted by nearest deadline. The badge shows days left, **Not open yet**, **In progress** (an unfinished attempt) or **Overdue · late until …** when late work is still accepted. Filter by **Course** or type in the search box at the top.",
          },
          {
            vi: "Mục **Thiếu bài** liệt kê bài đã hết hạn nhận hoặc đã bị đóng mà bạn chưa nộp — hãy liên hệ giáo viên nếu cần xin gia hạn. Bấm vào một dòng để mở bài.",
            en: "**Missing** lists items that are closed or past due without a submission — contact your instructor if you need an extension. Click a row to open it.",
          },
        ],
        shot: {
          id: "grades-and-todo-2",
          alt: { vi: "Trang Việc cần làm", en: "The To-do page" },
          callouts: [
            { region: "filter", text: { vi: "Lọc theo khóa học.", en: "Filter by course." } },
            { region: "pending", text: { vi: "Việc còn làm được, theo hạn gần nhất.", en: "Work you can still do, soonest first." } },
            { region: "badge", text: { vi: "Thời gian còn lại hoặc trạng thái.", en: "Time left or status." } },
            { region: "missing", text: { vi: "Bài đã hết hạn nhận mà chưa nộp.", en: "Closed items without a submission." } },
          ],
        },
        tip: {
          vi: "Hạn hiển thị đã tính theo hạn riêng nếu giáo viên gia hạn cho bạn. Bài giáo viên nhập điểm trực tiếp (nộp giấy, làm bù) được coi như đã xong.",
          en: "Deadlines already reflect any personal extension. Items your instructor graded directly (paper submission, make-up) count as done.",
        },
      },
      {
        title: { vi: "Xem điểm mọi khóa học", en: "See grades for every course" },
        body: [
          {
            vi: "Trang **Điểm số** hiển thị **Điểm tổng kết TB** của các khóa đang có điểm và một thẻ cho mỗi khóa học: điểm tổng kết thang 10, số mục đã chấm và trọng số bài tập / kiểm tra do giáo viên đặt. Bấm vào một khóa để mở danh sách từng đầu điểm.",
            en: "**Grades** shows your **Average final score** across graded courses and a card per course: final score out of 10, items graded, and the assignment / quiz weights your instructor set. Click a course to expand its grade items.",
          },
          {
            vi: "Mục có nhãn **Chưa công bố** là bài đã chấm nhưng giáo viên chưa công bố điểm. Bấm **Mở sổ điểm khóa học →** để xem bảng điểm chi tiết của khóa.",
            en: "Items tagged **Not released** are graded but the instructor has not released the score yet. Click **Open course gradebook →** for the course's detailed report.",
          },
        ],
        shot: {
          id: "grades-and-todo-3",
          alt: { vi: "Trang Điểm số với một khóa học đang mở", en: "The Grades page with one course expanded" },
          callouts: [
            { region: "average", text: { vi: "Điểm tổng kết trung bình các khóa.", en: "Average final score across courses." } },
            { region: "course", text: { vi: "Điểm tổng kết và trọng số của khóa.", en: "Course final score and weights." } },
            { region: "items", text: { vi: "Điểm từng bài, kèm quy đổi thang 10.", en: "Each item's score, also on a 10 scale." } },
            { region: "gradebook", text: { vi: "Mở bảng điểm chi tiết của khóa.", en: "Open the course grade report." } },
          ],
        },
      },
      {
        title: { vi: "Đọc bảng điểm cá nhân trong khóa học", en: "Read your course grade report" },
        body: [
          {
            vi: "Trong trang khóa học, tab **Điểm số** là **Bảng điểm cá nhân**: điểm tổng kết thang 10 (nhãn **Tạm tính** khi còn mục chưa chấm), trung bình bài tập, kiểm tra và bảng từng đầu điểm với trọng số, điểm, trung bình lớp, nhận xét và lịch sử điểm. Bấm **Cách tính điểm** để xem công thức.",
            en: "On a course page, the **Grades** tab is your **Personal grade report**: final score out of 10 (tagged **Provisional** while items are ungraded), assignment and quiz averages, and a table of every grade item with weight, score, class average, feedback and grade history. Click **How grades work** to see the formula.",
          },
        ],
        shot: {
          id: "grades-and-todo-4",
          alt: { vi: "Tab Điểm số trong trang khóa học", en: "The Grades tab of a course" },
          callouts: [
            { region: "tab", text: { vi: "Tab Điểm số của khóa học.", en: "The course Grades tab." } },
            { region: "final", text: { vi: "Điểm tổng kết, xếp loại, so với lớp.", en: "Final score, rank and class comparison." } },
            { region: "formula", text: { vi: "Giải thích cách tính điểm.", en: "Explains the calculation." } },
            { region: "table", text: { vi: "Từng đầu điểm với trọng số và nhận xét.", en: "Each item with weight and feedback." } },
          ],
        },
      },
    ],
    faqs: [
      {
        q: { vi: "Vì sao điểm tổng kết ghi Tạm tính?", en: "Why is my final score Provisional?" },
        a: {
          vi: "Khóa học còn đầu điểm chưa chấm, nên kết quả hiện chỉ tính trên các bài đã có điểm và có thể thay đổi.",
          en: "Some grade items are still ungraded, so the score only uses graded items and may change.",
        },
      },
      {
        q: { vi: "Đã có điểm nhưng không thấy trên trang Điểm số?", en: "My work is graded but I can't see the score?" },
        a: {
          vi: "Giáo viên đang để chế độ công bố điểm thủ công cho bài đó; điểm hiện ngay khi giáo viên bấm công bố.",
          en: "The instructor releases that assignment's grades manually; the score appears as soon as it is released.",
        },
      },
    ],
    related: ["submit-assignment", "take-quiz", "calendar", "notifications", "gradebook"],
  },
];
