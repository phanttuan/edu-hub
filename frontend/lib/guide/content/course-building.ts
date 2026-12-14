import { FolderPlus, Layers, ListChecks, Route, Sparkles } from "lucide-react";
import type { GuideFeature } from "../types";

/** Cụm "Xây dựng khóa học" — ảnh khai báo ở scripts/guide-shots/course-building.mjs */
export const COURSE_BUILDING: GuideFeature[] = [
  {
    slug: "create-course",
    cluster: "course-building",
    roles: ["teacher"],
    icon: FolderPlus,
    title: { vi: "Tạo và quản lý khóa học", en: "Create and manage a course" },
    summary: {
      vi: "Tạo khóa học mới, nhận mã khóa học để mời học viên, chỉnh sửa thông tin và chuyển khóa học giữa các trạng thái Đang diễn ra, Đã kết thúc, Đã lưu trữ.",
      en: "Create a course, get the course code to invite students, edit its details and move it between In progress, Ended and Archived.",
    },
    location: { vi: "Thanh bên trái → Khóa học → Tạo khóa học mới", en: "Left sidebar → Courses → New course" },
    prerequisites: [{ vi: "Đã đăng nhập bằng tài khoản giáo viên.", en: "You are signed in with an instructor account." }],
    steps: [
      {
        title: { vi: "Mở danh sách khóa học", en: "Open your course list" },
        body: [
          {
            vi: "Bấm **Khóa học** ở thanh bên trái để mở trang **Khóa học của tôi**. Dùng ô lọc trạng thái, ô **Tìm kiếm...** và kiểu sắp xếp để tìm nhanh; chuyển giữa dạng **Lưới** và **Danh sách** tùy ý.",
            en: "Click **Courses** in the left sidebar to open **My Courses**. Use the status filter, the **Search...** box and the sort order to find a course quickly; switch between **Grid** and **List** views as you like.",
          },
          {
            vi: "Bộ lọc **Tất cả** hiển thị các khóa đang dạy và đã kết thúc; khóa đã lưu trữ chỉ hiện khi chọn **Đã lưu trữ**.",
            en: "The **All** filter shows courses in progress and ended; archived courses only appear when you choose **Archived**.",
          },
        ],
        shot: {
          id: "create-course-1",
          alt: { vi: "Trang Khóa học của tôi", en: "The My Courses page" },
          callouts: [
            { region: "create", text: { vi: "Tạo khóa học mới.", en: "Create a new course." } },
            { region: "status", text: { vi: "Lọc theo trạng thái, kể cả khóa đã lưu trữ.", en: "Filter by status, including archived courses." } },
            { region: "search", text: { vi: "Tìm theo tên hoặc mã khóa học.", en: "Search by course name or code." } },
            { region: "view", text: { vi: "Hiển thị dạng lưới hoặc danh sách.", en: "Grid or list view." } },
            { region: "card", text: { vi: "Menu ⋮ của từng khóa học: sửa, đổi trạng thái, xóa.", en: "Each course's ⋮ menu: edit, change status, delete." } },
          ],
        },
      },
      {
        title: { vi: "Tạo khóa học", en: "Create the course" },
        body: [
          {
            vi: "Bấm **Tạo khóa học mới**, nhập **Tên khóa học** (bắt buộc, tối đa 255 ký tự) và **Mô tả** ngắn (không bắt buộc, tối đa 2.000 ký tự), rồi bấm **Lưu**.",
            en: "Click **New course**, enter the **Course name** (required, up to 255 characters) and an optional short **Description** (up to 2,000 characters), then click **Save**.",
          },
          {
            vi: "Khóa học mới ở trạng thái **Đang diễn ra** và được cấp ngay một **mã khóa học** 8 ký tự. Gửi mã này cho học viên để họ tự tham gia lớp.",
            en: "The new course starts **In progress** and immediately gets an 8-character **course code**. Share this code with your students so they can join.",
          },
        ],
        shot: {
          id: "create-course-2",
          alt: { vi: "Hộp thoại tạo khóa học mới", en: "The create course dialog" },
          callouts: [
            { region: "name", text: { vi: "Tên khóa học (bắt buộc).", en: "Course name (required)." } },
            { region: "desc", text: { vi: "Giới thiệu ngắn, hiện trên thẻ khóa học.", en: "Short overview shown on the course card." } },
            { region: "save", text: { vi: "Lưu để tạo khóa học.", en: "Save to create the course." } },
          ],
        },
        tip: {
          vi: "Mã khóa học do hệ thống sinh và không chứa các ký tự dễ nhầm như 0, O, 1, I.",
          en: "The course code is generated for you and avoids look-alike characters such as 0, O, 1 and I.",
        },
      },
      {
        title: { vi: "Sửa thông tin và đổi trạng thái", en: "Edit details and change status" },
        body: [
          {
            vi: "Bấm nút **⋮** trên thẻ khóa học để mở menu: **Chỉnh sửa** (đổi tên, mô tả), **Tạm ngừng nhận học viên** / **Nhận học viên trở lại**, **Đổi mã khóa học**, **Kết thúc khóa học**, **Lưu trữ** và **Xóa khóa học**.",
            en: "Click the **⋮** button on a course card to open its menu: **Edit** (name, description), **Pause enrollment** / **Resume enrollment**, **Reset course code**, **End course**, **Archive** and **Delete course**.",
          },
          {
            vi: "**Kết thúc khóa học** chuyển sang **Đã kết thúc**: ngừng nhận học viên và không tạo hoạt động mới, nhưng bạn vẫn chấm bài, sửa điểm và chỉnh nội dung hiện có; dùng **Mở lại khóa học** để quay lại. **Lưu trữ** đưa khóa học về chế độ chỉ đọc, giữ nguyên nội dung và điểm; chọn **Khôi phục khóa học** để mở lại bất kỳ lúc nào.",
            en: "**End course** moves it to **Ended**: no new enrollments or activities, but you can still grade, adjust scores and edit existing content; use **Reopen course** to go back. **Archive** makes the course read-only while keeping all content and grades; choose **Restore course** to bring it back at any time.",
          },
        ],
        shot: {
          id: "create-course-3",
          alt: { vi: "Menu thao tác của một khóa học", en: "A course's action menu" },
          callouts: [
            { region: "edit", text: { vi: "Sửa tên và mô tả.", en: "Edit name and description." } },
            { region: "join", text: { vi: "Tạm khóa mã tham gia với người mới.", en: "Temporarily block new students from joining." } },
            { region: "code", text: { vi: "Cấp mã mới; mã cũ hết hiệu lực ngay.", en: "Issue a new code; the old one stops working." } },
            { region: "end", text: { vi: "Chuyển sang Đã kết thúc.", en: "Mark the course as Ended." } },
            { region: "archive", text: { vi: "Lưu trữ ở chế độ chỉ đọc.", en: "Archive as read-only." } },
            { region: "remove", text: { vi: "Xóa vĩnh viễn (chỉ khi chưa có bài làm, điểm).", en: "Delete permanently (only with no student work or grades)." } },
          ],
        },
        warning: {
          vi: "**Xóa khóa học** xóa vĩnh viễn toàn bộ chủ đề và học liệu, và chỉ thực hiện được khi khóa học chưa phát sinh bài làm hoặc điểm số. Khóa học đã có học viên làm bài thì hãy dùng **Lưu trữ**.",
          en: "**Delete course** permanently removes all topics and materials, and only works when the course has no student work or grades. For a course that has been used, choose **Archive** instead.",
        },
      },
      {
        title: { vi: "Vào trang khóa học", en: "Open the course page" },
        body: [
          {
            vi: "Bấm **Truy cập** trên thẻ (hoặc **Vào khóa học** trong menu ⋮). Phần đầu trang hiện **mã khóa học** và **Trạng thái khóa học**; nút **Đổi mã khóa học** cũng có ở đây khi khóa đang diễn ra.",
            en: "Click **Open** on the card (or **Open course** in the ⋮ menu). The page header shows the **course code** and **Course status**; the **Reset code** button is here too while the course is in progress.",
          },
          {
            vi: "Các thẻ **Nội dung**, **Thành viên**, **Sổ điểm**, **Tình hình học tập** và **Thùng rác** gom mọi việc quản lý lớp trong một trang.",
            en: "The **Content**, **Members**, **Gradebook**, **Analytics** and **Trash** tabs bring all class management into one page.",
          },
        ],
        shot: {
          id: "create-course-4",
          alt: { vi: "Phần đầu trang khóa học của giáo viên", en: "The top of the instructor's course page" },
          callouts: [
            { region: "code", text: { vi: "Mã khóa học gửi cho học viên.", en: "The course code to share with students." } },
            { region: "status", text: { vi: "Trạng thái hiện tại của khóa học.", en: "The course's current status." } },
            { region: "regen", text: { vi: "Cấp mã khóa học mới.", en: "Issue a new course code." } },
            { region: "edit", text: { vi: "Bật/tắt chế độ chỉnh sửa nội dung.", en: "Turn content edit mode on or off." } },
            { region: "tabs", text: { vi: "Nội dung, thành viên, sổ điểm, phân tích, thùng rác.", en: "Content, members, gradebook, analytics, trash." } },
          ],
        },
      },
    ],
    outcome: {
      vi: "Khóa học xuất hiện trong danh sách với mã riêng; học viên nhập mã để tham gia và bạn bắt đầu thêm chủ đề, học liệu.",
      en: "The course appears in your list with its own code; students enter the code to join, and you can start adding topics and materials.",
    },
    faqs: [
      {
        q: { vi: "Khóa học có ngày bắt đầu, kết thúc không?", en: "Can I set start and end dates?" },
        a: {
          vi: "Biểu mẫu chỉ gồm tên và mô tả. Khi lớp học xong, hãy dùng Kết thúc khóa học; lịch mở và hạn nộp được đặt riêng cho từng bài tập, đề kiểm tra.",
          en: "The form only has a name and description. When the class is over, use End course; open and due dates are set on each assignment and quiz.",
        },
      },
      {
        q: { vi: "Đổi mã khóa học có làm mất học viên đang học không?", en: "Does resetting the code remove current students?" },
        a: {
          vi: "Không. Học viên đã tham gia vẫn học bình thường; chỉ người mới phải dùng mã mới.",
          en: "No. Enrolled students stay in the course; only new students need the new code.",
        },
      },
    ],
    related: ["course-content", "manage-members", "join-course"],
  },
  {
    slug: "course-content",
    cluster: "course-building",
    roles: ["teacher"],
    icon: Layers,
    title: { vi: "Tổ chức chủ đề và học liệu", en: "Organise topics and materials" },
    summary: {
      vi: "Chia khóa học thành các chủ đề, thêm trang nội dung, tệp, thư mục, liên kết và nhãn; ẩn hoặc hiện với học viên, sắp xếp lại và xem trước tệp PDF, Word, Excel.",
      en: "Split a course into topics, add pages, files, folders, links and text notes; show or hide them, reorder them and preview PDF, Word and Excel files.",
    },
    location: { vi: "Khóa học → (chọn khóa học) → thẻ Nội dung", en: "Courses → (pick a course) → Content tab" },
    prerequisites: [
      { vi: "Khóa học đang diễn ra (khóa đã kết thúc không thêm được chủ đề, nội dung mới; khóa lưu trữ chỉ đọc).", en: "The course is in progress (ended courses can't get new topics or items; archived courses are read-only)." },
    ],
    steps: [
      {
        title: { vi: "Bật chế độ chỉnh sửa và thêm chủ đề", en: "Turn on edit mode and add topics" },
        body: [
          {
            vi: "Trên trang khóa học, kiểm tra công tắc **Đang chỉnh sửa** ở thanh trên cùng đã bật (mặc định bật với giáo viên). Cuộn xuống dưới phần thông báo, bấm **Thêm chủ đề**, nhập **Tên chủ đề** rồi bấm **Lưu**.",
            en: "On the course page, make sure the **Editing on** switch in the top bar is on (it is on by default for instructors). Scroll below the announcements, click **Add topic**, enter a **Topic name** and click **Save**.",
          },
          {
            vi: "Chủ đề **Chung** luôn nằm đầu khóa học, dành cho tài liệu dùng chung như đề cương. Menu **⋮** của các chủ đề khác có **Đổi tên chủ đề**, **Ẩn khỏi danh sách học tập**, chuyển lên/xuống và **Xóa chủ đề**.",
            en: "The **Chung** (general) topic always sits at the top for shared material such as the syllabus. The **⋮** menu of other topics offers **Rename topic**, **Hide from course outline**, move up/down and **Delete topic**.",
          },
        ],
        shot: {
          id: "course-content-1",
          alt: { vi: "Danh sách chủ đề ở chế độ chỉnh sửa", en: "The topic list in edit mode" },
          callouts: [
            { region: "edit", text: { vi: "Công tắc chế độ chỉnh sửa.", en: "Edit mode switch." } },
            { region: "hint", text: { vi: "Kéo thả hoặc dùng menu ⋮ để đổi thứ tự.", en: "Drag, or use the ⋮ menu, to reorder." } },
            { region: "add", text: { vi: "Thêm chủ đề mới.", en: "Add a new topic." } },
            { region: "expand", text: { vi: "Mở rộng hoặc thu gọn mọi chủ đề.", en: "Expand or collapse all topics." } },
            { region: "topic", text: { vi: "Bấm tên chủ đề để mở xem nội dung bên trong.", en: "Click a topic name to show what's inside." } },
          ],
        },
        tip: {
          vi: "Xóa chủ đề sẽ chuyển chủ đề cùng mọi mục bên trong vào **Thùng rác**; bạn khôi phục được trong 30 ngày.",
          en: "Deleting a topic moves it and everything inside to the **Trash**; you can restore it within 30 days.",
        },
      },
      {
        title: { vi: "Chọn loại học liệu", en: "Pick a material type" },
        body: [
          {
            vi: "Bấm **Thêm nội dung** ở dòng tiêu đề chủ đề. Thẻ **Tài nguyên** gồm 5 loại học liệu:",
            en: "Click **Add content** on the topic header. The **Resources** tab lists 5 material types:",
          },
          {
            vi: "**Trang nội dung** – bài giảng soạn trực tiếp; **Tệp tài liệu** – một tệp PDF, Word, slide, video…; **Thư mục** – nhiều tệp trong một mục; **Liên kết ngoài** – trang web, tài liệu trực tuyến, phòng Google Meet; **Nhãn & ghi chú** – đoạn ghi chú hiển thị ngay trên trang khóa học. Bấm **Chi tiết** dưới mỗi ô để đọc mô tả.",
            en: "**Page** – a lesson written in the editor; **File** – one PDF, Word, slide deck, video…; **Folder** – several files in one item; **External link** – a website, online document or meeting room; **Text & media note** – a note shown directly on the course page. Click **Details** under a tile to read its description.",
          },
        ],
        shot: {
          id: "course-content-2",
          alt: { vi: "Màn hình chọn loại hoạt động hoặc tài nguyên", en: "Choosing an activity or resource type" },
          callouts: [
            { region: "tabs", text: { vi: "Lọc Hoạt động hoặc Tài nguyên.", en: "Filter Activities or Resources." } },
            { region: "page", text: { vi: "Bài giảng soạn trực tiếp.", en: "Lesson written in the editor." } },
            { region: "file", text: { vi: "Một tệp tài liệu.", en: "A single file." } },
            { region: "folder", text: { vi: "Nhiều tệp gom trong một mục.", en: "Several files in one item." } },
            { region: "url", text: { vi: "Liên kết tới trang bên ngoài.", en: "Link to an external page." } },
            { region: "label", text: { vi: "Ghi chú hiện ngay trên trang khóa học.", en: "A note shown on the course page." } },
            { region: "info", text: { vi: "Xem mô tả từng loại.", en: "Read what each type does." } },
          ],
        },
      },
      {
        title: { vi: "Soạn nội dung và chọn ẩn/hiện", en: "Fill in the item and choose visibility" },
        body: [
          {
            vi: "Nhập **Tiêu đề** và **Mô tả** (tùy chọn; đánh dấu **Hiển thị mô tả trên trang khóa học** nếu muốn hiện). Tùy loại: soạn **Nội dung bài học**, kéo thả tệp vào ô tải lên, dán **Đường dẫn ngoài** rồi bấm **Mở thử**, hoặc nhập **Nội dung hiển thị** cho nhãn.",
            en: "Enter a **Title** and an optional **Description** (tick **Show description on course page** to display it). Depending on the type: write the **Lesson content**, drop files into the upload box, paste the **External URL** and click **Test link**, or type the **Displayed content** of a note.",
          },
          {
            vi: "Mục **Hiển thị** cho phép chọn **Cách mở** tệp, liên kết (**Tự động**, **Nhúng trên trang**, **Tải xuống máy**…) và cách hiện danh sách tệp của thư mục. Ở **Cài đặt hiển thị**, chọn **Trạng thái** và **Chủ đề**, rồi bấm **Lưu và về khóa học**; bấm **Lưu bản nháp** để lưu mà vẫn ẩn với học viên.",
            en: "The **Appearance** section sets the **Display mode** of files and links (**Automatic**, **Embed on page**, **Force download**…) and the folder layout. Under **Visibility**, choose the **Status** and **Topic**, then click **Save & return to course**; click **Save as draft** to save while keeping it hidden from students.",
          },
        ],
        shot: {
          id: "course-content-3",
          alt: { vi: "Biểu mẫu thêm tệp tài liệu", en: "The form for adding a file" },
          callouts: [
            { region: "change", text: { vi: "Đổi sang loại học liệu khác.", en: "Switch to another type." } },
            { region: "title", text: { vi: "Tiêu đề hiển thị trong khóa học.", en: "Title shown in the course." } },
            { region: "drop", text: { vi: "Kéo thả hoặc bấm để chọn tệp (giới hạn dung lượng ghi ngay dưới).", en: "Drop or browse for a file (size limit shown below)." } },
            { region: "status", text: { vi: "Hiện với học viên hay Ẩn với học viên.", en: "Visible to or hidden from students." } },
            { region: "topic", text: { vi: "Chủ đề chứa mục này.", en: "The topic this item belongs to." } },
            { region: "save", text: { vi: "Lưu và quay về trang khóa học.", en: "Save and go back to the course." } },
            { region: "draft", text: { vi: "Lưu bản nháp, ẩn với học viên.", en: "Save as a hidden draft." } },
          ],
        },
        tip: {
          vi: "Thư mục chứa tối đa 50 tệp, mỗi lần lưu tải lên tối đa 20 tệp. Các tệp thực thi như .exe, .bat, .js, .html bị chặn.",
          en: "A folder holds up to 50 files, with up to 20 uploaded per save. Executable files such as .exe, .bat, .js and .html are blocked.",
        },
      },
      {
        title: { vi: "Ẩn/hiện và sắp xếp lại", en: "Show, hide and reorder" },
        body: [
          {
            vi: "Mục đang ẩn có nhãn **Ẩn với học viên**. Bấm **⋮** cuối dòng để **Xem**, **Chỉnh sửa**, **Hiện với học viên** / **Ẩn với học viên**, **Chuyển lên trên** / **Chuyển xuống dưới** hoặc **Xóa** (chuyển vào thùng rác).",
            en: "Hidden items carry a **Hidden from students** badge. Click **⋮** at the end of a row to **View**, **Edit**, **Show to students** / **Hide from students**, **Move up** / **Move down** or **Delete** (move to trash).",
          },
          {
            vi: "Bạn cũng có thể giữ tay nắm ⠿ bên trái để kéo thả mục trong cùng chủ đề hoặc sang chủ đề khác.",
            en: "You can also grab the ⠿ handle on the left to drag an item within a topic or into another topic.",
          },
        ],
        shot: {
          id: "course-content-4",
          alt: { vi: "Menu thao tác của một học liệu đang ẩn", en: "The action menu of a hidden item" },
          callouts: [
            { region: "handle", text: { vi: "Kéo để đổi vị trí.", en: "Drag to move." } },
            { region: "hidden", text: { vi: "Mục đang ẩn với học viên.", en: "This item is hidden from students." } },
            { region: "show", text: { vi: "Công bố cho học viên thấy.", en: "Publish it to students." } },
            { region: "move", text: { vi: "Đổi thứ tự bằng menu.", en: "Reorder from the menu." } },
            { region: "trash", text: { vi: "Chuyển vào thùng rác (khôi phục được 30 ngày).", en: "Move to trash (restorable for 30 days)." } },
          ],
        },
      },
      {
        title: { vi: "Xem trước tệp", en: "Preview files" },
        body: [
          {
            vi: "Bấm tên học liệu để mở. Tệp PDF, ảnh, video hiển thị ngay trên trang; tệp Word (.docx) và Excel (.xlsx, .xls, .csv) mở bằng trình xem tích hợp, không cần tải về. Bấm **Xem toàn màn hình** để xem rộng hơn.",
            en: "Click an item's title to open it. PDFs, images and videos display on the page; Word (.docx) and Excel (.xlsx, .xls, .csv) files open in the built-in viewer without downloading. Click **Fullscreen preview** for a larger view.",
          },
          {
            vi: "Với thư mục, bấm biểu tượng con mắt (**Xem**) cạnh từng tệp để xem trước, hoặc **Tải tất cả** để tải cả thư mục.",
            en: "In a folder, click the eye icon (**Preview**) next to a file to preview it, or **Download all** to get the whole folder.",
          },
        ],
        shot: {
          id: "course-content-5",
          alt: { vi: "Trang xem một thư mục tài liệu", en: "Viewing a folder" },
          callouts: [
            { region: "edit", text: { vi: "Sửa học liệu này.", en: "Edit this item." } },
            { region: "file", text: { vi: "Bấm tên tệp để mở trình xem.", en: "Click a file name to open the viewer." } },
            { region: "preview", text: { vi: "Xem trước tệp.", en: "Preview the file." } },
            { region: "all", text: { vi: "Tải toàn bộ tệp.", en: "Download every file." } },
            { region: "back", text: { vi: "Quay về đúng chủ đề trên trang khóa học.", en: "Back to this topic on the course page." } },
          ],
        },
      },
    ],
    outcome: {
      vi: "Học viên thấy các chủ đề và học liệu đang hiện theo đúng thứ tự bạn sắp xếp; mục nháp hoặc đang ẩn chỉ giáo viên thấy.",
      en: "Students see the visible topics and items in the order you set; drafts and hidden items are only visible to you.",
    },
    faqs: [
      {
        q: { vi: "Ẩn chủ đề khác ẩn từng học liệu thế nào?", en: "How is hiding a topic different from hiding an item?" },
        a: {
          vi: "Ẩn khỏi danh sách học tập ẩn cả chủ đề khỏi đề cương của học viên, điểm và lịch sử vẫn được giữ. Ẩn với học viên trên từng học liệu chỉ ẩn riêng mục đó.",
          en: "Hide from course outline removes the whole topic from the students' outline while keeping grades and history. Hide from students on an item hides only that item.",
        },
      },
      {
        q: { vi: "Lỡ xóa nhầm học liệu?", en: "I deleted an item by mistake?" },
        a: {
          vi: "Mở thẻ Thùng rác của khóa học và bấm khôi phục trong vòng 30 ngày; mục trở về đúng chủ đề cũ.",
          en: "Open the course's Trash tab and restore it within 30 days; it returns to its original topic.",
        },
      },
    ],
    related: ["create-course", "ai-teaching-plan", "trash", "study-materials"],
  },
  {
    slug: "question-bank",
    cluster: "course-building",
    roles: ["teacher"],
    icon: ListChecks,
    title: { vi: "Ngân hàng câu hỏi", en: "Question bank" },
    summary: {
      vi: "Soạn câu hỏi trắc nghiệm một đáp án hoặc nhiều đáp án, có công thức toán, xếp vào các bộ câu hỏi và gắn với mục tiêu học tập để dùng lại cho mọi đề kiểm tra.",
      en: "Write single- or multiple-answer questions, with maths formulas, sort them into question sets and link them to learning objectives for reuse in any quiz.",
    },
    location: { vi: "Thanh bên trái → Ngân hàng câu hỏi", en: "Left sidebar → Question bank" },
    prerequisites: [{ vi: "Đã đăng nhập bằng tài khoản giáo viên.", en: "You are signed in with an instructor account." }],
    steps: [
      {
        title: { vi: "Tổ chức bộ câu hỏi", en: "Organise question sets" },
        body: [
          {
            vi: "Mở **Ngân hàng câu hỏi**. Cột **Bộ câu hỏi** bên trái liệt kê các bộ của bạn cùng **Tất cả**, **Chưa phân bộ**, **Đã ẩn** và **Chờ duyệt**. Bấm **+** để tạo bộ mới; trỏ vào một bộ để đổi tên hoặc xóa.",
            en: "Open **Question bank**. The **Question sets** column on the left lists your sets plus **All**, **Unfiled**, **Hidden** and **Pending review**. Click **+** to create a set; hover a set to rename or delete it.",
          },
          {
            vi: "Dùng ô **Tìm nội dung câu hỏi...** và bộ lọc **Mọi loại** để thu hẹp danh sách. Mỗi câu hiện loại, điểm, phiên bản, số đề đang dùng và mục tiêu học tập đã gắn.",
            en: "Use the **Search question text...** box and the **All types** filter to narrow the list. Each question shows its type, points, version, how many quizzes use it and its linked objective.",
          },
        ],
        shot: {
          id: "question-bank-1",
          alt: { vi: "Trang ngân hàng câu hỏi", en: "The question bank page" },
          callouts: [
            { region: "filters", text: { vi: "Các bộ câu hỏi và bộ lọc nhanh.", en: "Your sets and quick filters." } },
            { region: "sets", text: { vi: "Tạo bộ câu hỏi mới.", en: "Create a new set." } },
            { region: "create", text: { vi: "Soạn câu hỏi mới.", en: "Write a new question." } },
            { region: "search", text: { vi: "Tìm theo nội dung câu hỏi.", en: "Search by question text." } },
            { region: "type", text: { vi: "Lọc một đáp án / nhiều đáp án.", en: "Filter single / multiple answer." } },
            { region: "actions", text: { vi: "Sửa hoặc ẩn câu hỏi.", en: "Edit or hide a question." } },
          ],
        },
        tip: {
          vi: "Xóa một bộ chỉ bỏ phân loại: các câu hỏi bên trong được giữ nguyên và chuyển về **Chưa phân bộ**.",
          en: "Deleting a set only removes the grouping: its questions are kept and move to **Unfiled**.",
        },
      },
      {
        title: { vi: "Soạn câu hỏi", en: "Write a question" },
        body: [
          {
            vi: "Bấm **Tạo câu hỏi**, nhập **Nội dung câu hỏi**. Đánh dấu **Soạn bằng Markdown** để chèn ảnh, công thức toán đặt giữa hai dấu `$` (ví dụ `$x^2$`) hoặc khối mã; phần **Xem trước** hiện ngay kết quả.",
            en: "Click **New question** and enter the **Question text**. Tick **Format with Markdown** to add images, maths between `$` signs (for example `$x^2$`) or code blocks; the **Preview** shows the result instantly.",
          },
          {
            vi: "Chọn **Loại câu hỏi**: **Một đáp án** cần đúng 1 lựa chọn đúng; **Nhiều đáp án** cần ít nhất 2 lựa chọn đúng và 1 lựa chọn sai. Mỗi câu có ít nhất 2 lựa chọn không trùng nhau; bấm **Thêm lựa chọn** để thêm và đánh dấu ô bên trái cho đáp án đúng.",
            en: "Choose the **Question type**: **Single answer** needs exactly 1 correct choice; **Multiple answers** needs at least 2 correct and 1 wrong choice. Every question needs at least 2 distinct choices; click **Add choice** for more and tick the box on the left of each correct answer.",
          },
          {
            vi: "Đặt **Điểm mặc định** (từ 0,01), chọn **Bộ câu hỏi**, thêm **Giải thích đáp án** (hiện cho học viên khi đáp án được công bố) và chọn **Mục tiêu học tập** nếu muốn, rồi bấm **Tạo câu hỏi**.",
            en: "Set the **Default points** (0.01 or more), pick a **Question set**, add an optional **Explanation** (shown to students once answers are revealed) and a **Learning objective**, then click **New question** at the bottom of the form.",
          },
        ],
        shot: {
          id: "question-bank-2",
          alt: { vi: "Biểu mẫu tạo câu hỏi có công thức toán", en: "Creating a question with a maths formula" },
          callouts: [
            { region: "content", text: { vi: "Nội dung câu hỏi (công thức đặt giữa dấu $).", en: "Question text (maths between $ signs)." } },
            { region: "markdown", text: { vi: "Bật Markdown để hiển thị công thức, ảnh.", en: "Turn on Markdown for formulas and images." } },
            { region: "preview", text: { vi: "Xem trước cách câu hỏi hiển thị.", en: "Preview how it will look." } },
            { region: "type", text: { vi: "Một đáp án hoặc nhiều đáp án.", en: "Single or multiple answers." } },
            { region: "set", text: { vi: "Bộ câu hỏi chứa câu này.", en: "The set it belongs to." } },
            { region: "choices", text: { vi: "Các lựa chọn; đánh dấu đáp án đúng.", en: "Choices; tick the correct ones." } },
            { region: "objective", text: { vi: "Gắn với mục tiêu học tập của một chủ đề.", en: "Link to a topic's learning objective." } },
          ],
        },
        tip: {
          vi: "Ô **Mục tiêu học tập** chỉ xuất hiện khi các chủ đề trong khóa học của bạn đã có mục tiêu. Gắn mục tiêu giúp báo cáo tình hình học tập cho biết học viên đang yếu ở mục tiêu nào.",
          en: "The **Learning objective** field only appears once topics in your courses have objectives. Linking objectives lets analytics show which objectives students struggle with.",
        },
      },
      {
        title: { vi: "Sửa, ẩn và theo dõi phiên bản", en: "Edit, hide and track versions" },
        body: [
          {
            vi: "Bấm biểu tượng bút để sửa. Nếu câu hỏi đang dùng trong đề kiểm tra, sửa nội dung hoặc đáp án sẽ tạo **phiên bản mới**: đề đã xuất bản giữ bản cũ, đề nháp dùng bản mới. Xem lại các bản trong **Lịch sử phiên bản**.",
            en: "Click the pencil icon to edit. If the question is used in a quiz, changing its text or answers creates a **new version**: published quizzes keep the old one, drafts use the new one. Review older versions in **Version history**.",
          },
          {
            vi: "Biểu tượng thùng rác sẽ **Ẩn câu hỏi** khỏi danh sách chọn cho đề mới mà không ảnh hưởng đề cũ; khôi phục bất kỳ lúc nào ở mục **Đã ẩn**.",
            en: "The bin icon will **Hide question** from new quizzes without touching existing ones; restore it any time from **Hidden**.",
          },
        ],
      },
    ],
    outcome: {
      vi: "Câu hỏi được lưu vào ngân hàng và sẵn sàng để thêm vào đề kiểm tra của bất kỳ khóa học nào bạn dạy.",
      en: "The question is saved to your bank, ready to add to a quiz in any course you teach.",
    },
    faqs: [
      {
        q: { vi: "Ngân hàng câu hỏi dùng chung cho mọi khóa học?", en: "Is the bank shared across my courses?" },
        a: {
          vi: "Có. Ngân hàng thuộc về tài khoản giáo viên của bạn; khi soạn đề ở khóa nào, bạn đều chọn được câu hỏi từ đây.",
          en: "Yes. The bank belongs to your instructor account, so you can pick from it when building a quiz in any of your courses.",
        },
      },
    ],
    related: ["ai-objectives-questions", "create-quiz", "quiz-analysis"],
  },
  {
    slug: "ai-teaching-plan",
    cluster: "course-building",
    roles: ["teacher"],
    icon: Route,
    title: { vi: "Đề xuất cấu trúc khóa học bằng AI", en: "AI-suggested course structure" },
    summary: {
      vi: "Dán đề cương để AI gợi ý khung chủ đề, học liệu, bài tập và đề kiểm tra (hoặc tự lên khung), chỉnh sửa bản xem trước rồi áp dụng vào khóa học một lần.",
      en: "Paste your syllabus for an AI-proposed outline of topics, materials, assignments and quizzes (or build one manually), refine the preview, then apply it to the course once.",
    },
    location: { vi: "Trang khóa học → Đề xuất cấu trúc khóa học", en: "Course page → Propose course structure" },
    prerequisites: [
      { vi: "Khóa học đang diễn ra và chưa áp dụng kế hoạch nào.", en: "The course is in progress and no plan has been applied yet." },
      { vi: "Còn lượt AI trong ngày nếu dùng gợi ý bằng AI.", en: "AI requests left today if you use the AI suggestion." },
    ],
    steps: [
      {
        title: { vi: "Nhập thông tin đầu vào", en: "Fill in the course inputs" },
        body: [
          {
            vi: "Trên trang khóa học, bấm **Đề xuất cấu trúc khóa học** (dưới ảnh bìa). Ở khung **Thông tin đầu vào**, kiểm tra **Tên khóa học**, đặt **Số chủ đề** (1–30), có thể thêm **Đối tượng học viên** và **Mô tả tóm tắt**.",
            en: "On the course page, click **Propose course structure** (below the banner). In **Course inputs**, check the **Course name**, set the **Number of topics** (1–30), and optionally add **Target learners** and a **Short description**.",
          },
          {
            vi: "Nhập **Mục tiêu học tập**, **Nội dung chính** (mỗi nội dung một dòng) và dán **Đề cương chi tiết** theo buổi/chương (tối đa 12.000 ký tự; AI cần ít nhất 40 ký tự). Không đưa thông tin cá nhân vào đề cương.",
            en: "Enter the **Learning objectives**, **Main topics** (one per line) and paste the **Syllabus** by week or unit (up to 12,000 characters; AI needs at least 40). Don't include personal data.",
          },
          {
            vi: "Bấm **Gợi ý bằng AI** để AI dựng khung (tốn 1 lượt AI), hoặc **Tự lên khung** để có sẵn số chủ đề trống và tự điền.",
            en: "Click **Suggest with AI** for an AI-built outline (uses 1 AI request), or **Build manually** to get empty topics to fill in yourself.",
          },
        ],
        shot: {
          id: "ai-teaching-plan-1",
          alt: { vi: "Biểu mẫu thông tin đầu vào của kế hoạch", en: "The plan input form" },
          callouts: [
            { region: "name", text: { vi: "Tên khóa học (lấy sẵn từ khóa).", en: "Course name (prefilled)." } },
            { region: "count", text: { vi: "Số chủ đề muốn tạo (1–30).", en: "How many topics (1–30)." } },
            { region: "objectives", text: { vi: "Mục tiêu học tập của cả khóa.", en: "Course-level objectives." } },
            { region: "topics", text: { vi: "Nội dung chính, mỗi dòng một ý.", en: "Main topics, one per line." } },
            { region: "syllabus", text: { vi: "Dán đề cương chi tiết.", en: "Paste the syllabus." } },
            { region: "ai", text: { vi: "Để AI đề xuất khung khóa học.", en: "Let AI propose the outline." } },
            { region: "manual", text: { vi: "Tự tạo khung trống.", en: "Build an empty outline yourself." } },
            { region: "quota", text: { vi: "Số lượt AI còn lại hôm nay.", en: "AI requests left today." } },
          ],
        },
        tip: {
          vi: "Đề cương cần được dán dưới dạng văn bản; chưa hỗ trợ tải tệp đề cương lên để AI đọc.",
          en: "The syllabus must be pasted as text; uploading a syllabus file for the AI to read isn't supported.",
        },
      },
      {
        title: { vi: "Hoàn thiện bản xem trước", en: "Refine the preview" },
        body: [
          {
            vi: "Trong **Xem trước & hoàn thiện nội dung**, mỗi chủ đề có ô **Tên chủ đề** và bảng các mục. Bấm **Chỉnh sửa** để hoàn thiện mục: tiêu đề, loại học liệu, nội dung, liên kết hoặc tệp đính kèm, lịch mở/hạn nộp, điểm tối đa và **Trạng thái khi tạo** (**Nháp** hoặc **Xuất bản**).",
            en: "In **Preview & refine items**, each topic has a **Topic title** field and a table of items. Click **Edit** to complete an item: title, material type, content, link or attachments, open/due dates, max score and **Initial status** (**Draft** or **Published**).",
          },
          {
            vi: "Thêm mục bằng **Học liệu**, **Bài tập**, **Đề kiểm tra**; đổi thứ tự bằng nút lên/xuống, kéo thả hoặc ô **Chuyển chủ đề**. Mỗi chủ đề có 1–20 mục, cả khóa tối đa 200 mục. Khung **Tổng quan kế hoạch** có phần **Đặt lịch hàng loạt** để gán lịch cho mọi bài tập, đề kiểm tra một lần.",
            en: "Add items with **Material**, **Assignment** and **Quiz**; reorder with the up/down buttons, drag and drop or **Move to topic**. Each topic holds 1–20 items, up to 200 in the course. The **Plan overview** has a **Bulk schedule** to date all assignments and quizzes at once.",
          },
        ],
        shot: {
          id: "ai-teaching-plan-2",
          alt: { vi: "Một chủ đề trong bản xem trước kế hoạch", en: "A topic in the plan preview" },
          callouts: [
            { region: "order", text: { vi: "Kéo, chuyển lên/xuống hoặc xóa chủ đề.", en: "Drag, move or remove the topic." } },
            { region: "title", text: { vi: "Tên chủ đề.", en: "Topic title." } },
            { region: "kind", text: { vi: "Loại mục.", en: "Item type." } },
            { region: "edit", text: { vi: "Hoàn thiện nội dung mục.", en: "Complete the item." } },
            { region: "status", text: { vi: "Nháp hoặc sẽ xuất bản, kèm lịch.", en: "Draft or will publish, with schedule." } },
            { region: "move", text: { vi: "Chuyển mục sang chủ đề khác.", en: "Move the item to another topic." } },
            { region: "add", text: { vi: "Thêm học liệu, bài tập, đề kiểm tra.", en: "Add a material, assignment or quiz." } },
          ],
        },
        tip: {
          vi: "Đề kiểm tra luôn được tạo ở dạng nháp; sau khi áp dụng, hãy thêm câu hỏi và xuất bản ở trang khóa học. Tệp đính kèm chỉ lưu tạm 24 giờ cho tới khi bạn áp dụng.",
          en: "Quizzes are always created as drafts; after applying, add questions and publish them from the course page. Attachments are kept for 24 hours until you apply.",
        },
      },
      {
        title: { vi: "Áp dụng vào khóa học", en: "Apply to the course" },
        body: [
          {
            vi: "Khung vàng liệt kê các mục còn thiếu thông tin; bấm vào từng dòng để sửa. Mục để **Nháp** được bổ sung nội dung sau, còn mục **Xuất bản** cần đầy đủ thông tin. Khi danh sách trống, bấm **Áp dụng vào khóa học** rồi xác nhận **Áp dụng**.",
            en: "The yellow box lists items that still need details; click a line to fix it. **Draft** items can be completed later, but **Published** items need every detail. When the list is empty, click **Apply to course** and confirm with **Apply plan**.",
          },
        ],
        shot: {
          id: "ai-teaching-plan-3",
          alt: { vi: "Phần áp dụng kế hoạch", en: "The apply section of the plan" },
          callouts: [
            { region: "addTopic", text: { vi: "Thêm chủ đề vào bản xem trước.", en: "Add a topic to the preview." } },
            { region: "issues", text: { vi: "Các mục cần bổ sung trước khi áp dụng.", en: "Items to complete before applying." } },
            { region: "apply", text: { vi: "Tạo toàn bộ chủ đề, mục trong khóa học.", en: "Create all topics and items in the course." } },
          ],
        },
        warning: {
          vi: "Mỗi khóa học chỉ áp dụng kế hoạch được một lần. Mục **Xuất bản** sẽ hiện ngay với học viên và gửi thông báo; hãy kiểm tra kỹ trước khi xác nhận.",
          en: "A plan can only be applied once per course. **Published** items become visible to students right away and send notifications, so review carefully before confirming.",
        },
      },
    ],
    outcome: {
      vi: "Các chủ đề và mục được tạo trong khóa học. Nút trên trang khóa học đổi thành Xem kế hoạch gốc để xem lại khung ban đầu và mở nhanh từng mục.",
      en: "The topics and items are created in the course. The button on the course page becomes View original plan, where you can review the outline and jump to each item.",
    },
    faqs: [
      {
        q: { vi: "AI có lưu gì vào khóa học trước khi tôi áp dụng không?", en: "Does the AI change my course before I apply?" },
        a: {
          vi: "Không. Gợi ý chỉ là bản xem trước; khóa học chỉ thay đổi khi bạn bấm Áp dụng vào khóa học. Bạn có thể bấm Gợi ý lại bằng AI để thay bản xem trước hiện tại.",
          en: "No. The suggestion is only a preview; the course changes only when you click Apply to course. Click Suggest again with AI to replace the current preview.",
        },
      },
      {
        q: { vi: "Không thấy nút Đề xuất cấu trúc khóa học?", en: "I don't see Propose course structure?" },
        a: {
          vi: "Nút chỉ có với giáo viên phụ trách khi khóa học đang diễn ra. Khóa đã kết thúc hoặc lưu trữ không tạo được cấu trúc mới.",
          en: "It's only shown to the course's instructor while the course is in progress. Ended or archived courses can't generate a new structure.",
        },
      },
    ],
    related: ["course-content", "ai-objectives-questions", "create-assignment", "create-quiz"],
  },
  {
    slug: "ai-objectives-questions",
    cluster: "course-building",
    roles: ["teacher"],
    icon: Sparkles,
    title: { vi: "AI gợi ý mục tiêu học tập và sinh câu hỏi", en: "AI learning objectives and question drafts" },
    summary: {
      vi: "Nhờ AI gợi ý mục tiêu học tập theo thang Bloom cho từng chủ đề và sinh câu hỏi trắc nghiệm từ nội dung bài học; mọi kết quả đều cần bạn duyệt trước khi dùng.",
      en: "Have AI suggest Bloom-level learning objectives for each topic and draft multiple-choice questions from lesson content; you review everything before it is used.",
    },
    location: {
      vi: "Trang khóa học → chủ đề → Mục tiêu học tập; Ngân hàng câu hỏi → Sinh bằng AI",
      en: "Course page → topic → Learning objectives; Question bank → Generate with AI",
    },
    prerequisites: [
      { vi: "Chủ đề đã có học liệu (AI đọc nội dung bài học để gợi ý).", en: "The topic already has materials (AI reads the lesson content)." },
      { vi: "Còn lượt AI trong ngày — xem huy hiệu “Còn …/… lượt AI hôm nay”.", en: "AI requests left today — check the “… AI requests left today” badge." },
    ],
    steps: [
      {
        title: { vi: "Gợi ý mục tiêu học tập", en: "Suggest learning objectives" },
        body: [
          {
            vi: "Bật chế độ chỉnh sửa, mở rộng một chủ đề và bấm **Thêm mục tiêu** (hoặc **Chỉnh sửa**) ở khung **Mục tiêu học tập**. Bấm **Gợi ý** để AI đọc các bài học trong chủ đề và đề xuất mục tiêu, mỗi mục tiêu kèm một mức Bloom.",
            en: "With edit mode on, expand a topic and click **Add objectives** (or **Edit**) in the **Learning objectives** box. Click **Suggest** so AI reads the topic's lessons and proposes objectives, each with a Bloom level.",
          },
          {
            vi: "Bấm **Thêm** cho từng gợi ý hoặc **Thêm tất cả**, sửa lại câu chữ, chọn mức **Nhớ**, **Hiểu**, **Vận dụng**, **Phân tích**, **Đánh giá** hay **Sáng tạo**, rồi bấm **Lưu mục tiêu**. Bạn cũng có thể tự nhập bằng **Thêm mục tiêu**.",
            en: "Click **Add** on a suggestion or **Add all**, refine the wording, choose **Remember**, **Understand**, **Apply**, **Analyze**, **Evaluate** or **Create**, then click **Save objectives**. You can also type your own with **Add objectives**.",
          },
        ],
        shot: {
          id: "ai-objectives-questions-1",
          alt: { vi: "Hộp thoại mục tiêu học tập của một chủ đề", en: "A topic's learning objectives dialog" },
          callouts: [
            { region: "ai", text: { vi: "AI gợi ý từ nội dung bài học của chủ đề.", en: "AI suggestions from the topic's lessons." } },
            { region: "quota", text: { vi: "Lượt AI còn lại, làm mới lúc 00:00.", en: "AI requests left, reset at 00:00." } },
            { region: "suggest", text: { vi: "Yêu cầu AI gợi ý.", en: "Ask AI for suggestions." } },
            { region: "text", text: { vi: "Nội dung mục tiêu, bắt đầu bằng động từ.", en: "Objective text, starting with a verb." } },
            { region: "bloom", text: { vi: "Mức nhận thức theo thang Bloom.", en: "Bloom cognitive level." } },
            { region: "add", text: { vi: "Tự thêm một mục tiêu.", en: "Add an objective yourself." } },
            { region: "save", text: { vi: "Lưu danh sách mục tiêu.", en: "Save the objectives." } },
          ],
        },
        tip: {
          vi: "Mỗi chủ đề có tối đa 10 mục tiêu, mỗi mục tiêu 10–300 ký tự và không trùng nhau. Học viên thấy danh sách này ở đầu chủ đề dưới dòng “Sau chủ đề này, học viên có thể:”.",
          en: "Each topic holds up to 10 objectives of 10–300 characters, with no duplicates. Students see them at the top of the topic under “After completing this topic, students will be able to:”.",
        },
      },
      {
        title: { vi: "Sinh câu hỏi từ bài học", en: "Generate questions from a lesson" },
        body: [
          {
            vi: "Trong **Ngân hàng câu hỏi**, bấm **Sinh bằng AI** (hoặc bấm **Sinh câu hỏi** trên trang một bài học). Chọn **Khóa học** và **Bài học**: trang nội dung đủ dài, hoặc tệp/thư mục có tệp PDF, Word (.docx), .txt, .md tối đa 10 MB.",
            en: "In **Question bank**, click **Generate with AI** (or click **Generate questions** on a lesson page). Pick the **Course** and **Lesson**: a page with enough text, or a file/folder containing a PDF, Word (.docx), .txt or .md file up to 10 MB.",
          },
          {
            vi: "Đặt **Số câu** (1–20; trên 10 câu dùng 2 lượt AI), chọn **Loại câu hỏi** **Một đáp án**, **Nhiều đáp án** hoặc **Kết hợp**, rồi bấm **Sinh câu hỏi**. Bạn có thể hủy khi đang chờ.",
            en: "Set the **Count** (1–20; more than 10 uses 2 AI requests), choose the **Question type** — **Single answer**, **Multiple answers** or **Mixed** — and click **Generate**. You can cancel while it runs.",
          },
        ],
        shot: {
          id: "ai-objectives-questions-2",
          alt: { vi: "Hộp thoại sinh câu hỏi bằng AI", en: "The generate questions with AI dialog" },
          callouts: [
            { region: "course", text: { vi: "Khóa học chứa bài học nguồn.", en: "Course of the source lesson." } },
            { region: "lesson", text: { vi: "Bài học hoặc tệp để AI đọc.", en: "Lesson or file for AI to read." } },
            { region: "count", text: { vi: "Số câu cần sinh (1–20).", en: "Number of questions (1–20)." } },
            { region: "type", text: { vi: "Một đáp án, nhiều đáp án hoặc kết hợp.", en: "Single, multiple or mixed." } },
            { region: "quota", text: { vi: "Lượt AI còn lại hôm nay.", en: "AI requests left today." } },
            { region: "submit", text: { vi: "Bắt đầu sinh câu hỏi.", en: "Start generating." } },
          ],
        },
      },
      {
        title: { vi: "Duyệt câu hỏi nháp", en: "Review the drafts" },
        body: [
          {
            vi: "Câu hỏi AI soạn nằm ở mục **Chờ duyệt**, chưa vào ngân hàng. Chọn bộ đích ở ô **Lưu vào**, gắn **Mục tiêu** (lấy từ chủ đề của bài học nguồn) nếu cần.",
            en: "AI-drafted questions wait under **Pending review** and are not in your bank yet. Choose the target set in **Save to** and link an **Objective** (from the source lesson's topic) if needed.",
          },
          {
            vi: "Với từng câu: bấm **Duyệt** để đưa vào ngân hàng, **Sửa** để chỉnh nội dung, lựa chọn, giải thích rồi **Lưu & duyệt**, hoặc **Bỏ** để loại câu không phù hợp.",
            en: "For each draft: click **Approve** to add it to the bank, **Edit** to adjust text, choices or explanation and then **Save & approve**, or **Discard** to drop it.",
          },
        ],
        shot: {
          id: "ai-objectives-questions-3",
          alt: { vi: "Danh sách câu hỏi AI chờ duyệt", en: "AI drafts awaiting review" },
          callouts: [
            { region: "pending", text: { vi: "Câu hỏi AI đang chờ duyệt.", en: "AI drafts awaiting review." } },
            { region: "target", text: { vi: "Bộ câu hỏi nhận câu đã duyệt.", en: "Set that receives approved questions." } },
            { region: "objective", text: { vi: "Gắn mục tiêu học tập.", en: "Link a learning objective." } },
            { region: "discard", text: { vi: "Bỏ câu hỏi.", en: "Discard the draft." } },
            { region: "edit", text: { vi: "Sửa trước khi duyệt.", en: "Edit before approving." } },
            { region: "approve", text: { vi: "Duyệt vào ngân hàng.", en: "Approve into the bank." } },
          ],
        },
        warning: {
          vi: "AI có thể sai. Hãy kiểm tra đáp án đúng và lời giải thích của từng câu trước khi duyệt.",
          en: "AI can be wrong. Check each draft's correct answers and explanation before approving.",
        },
      },
    ],
    outcome: {
      vi: "Chủ đề có danh sách mục tiêu rõ ràng, và các câu hỏi đã duyệt nằm trong ngân hàng, sẵn sàng thêm vào đề kiểm tra.",
      en: "Topics have clear objectives, and approved questions are in your bank, ready to add to quizzes.",
    },
    faqs: [
      {
        q: { vi: "Lượt AI được tính thế nào?", en: "How are AI requests counted?" },
        a: {
          vi: "Mỗi lần gợi ý mục tiêu, gợi ý cấu trúc khóa học hoặc sinh tới 10 câu hỏi dùng 1 lượt; sinh trên 10 câu dùng 2 lượt. Số lượt được làm mới lúc 00:00 mỗi ngày (giờ Việt Nam).",
          en: "Each objective suggestion, course structure suggestion or generation of up to 10 questions uses 1 request; more than 10 questions uses 2. Requests reset at 00:00 every day (Vietnam time).",
        },
      },
      {
        q: { vi: "Bài học bị ghi “(quá ngắn)”?", en: "A lesson is marked “(too short)”?" },
        a: {
          vi: "Trang nội dung cần ít nhất khoảng 200 ký tự văn bản để AI sinh câu hỏi. Hãy chọn bài khác hoặc bổ sung nội dung cho bài học.",
          en: "A page needs roughly 200 characters of text for AI to draft questions. Choose another lesson or add more content to it.",
        },
      },
    ],
    related: ["question-bank", "ai-teaching-plan", "learning-analysis"],
  },
];
