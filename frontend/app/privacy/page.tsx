import { Cookie, ShieldCheck, UserCheck } from "lucide-react";
import LegalDocument, { ContactLine, type LegalHighlight, type LegalSection } from "../components/legal/LegalDocument";

export const metadata = {
  title: "EduHub | Chính sách bảo vệ dữ liệu cá nhân",
  description: "Cách EduHub thu thập, sử dụng, lưu trữ và bảo vệ dữ liệu cá nhân của người dùng.",
};

const HIGHLIGHTS: LegalHighlight[] = [
  {
    icon: ShieldCheck,
    title: "Không bán dữ liệu",
    text: "Dữ liệu chỉ phục vụ việc dạy và học; không bán, không chia sẻ cho quảng cáo hay tiếp thị.",
  },
  {
    icon: Cookie,
    title: "Chỉ cookie cần thiết",
    text: "Chỉ dùng cookie để duy trì phiên đăng nhập; không có cookie quảng cáo hay công cụ theo dõi.",
  },
  {
    icon: UserCheck,
    title: "Bạn nắm quyền kiểm soát",
    text: "Bạn được xem, sửa, yêu cầu xóa dữ liệu của mình và rút lại sự đồng ý bất cứ lúc nào.",
  },
];

const SECTIONS: LegalSection[] = [
  {
    id: "pham-vi",
    title: "Phạm vi và bên chịu trách nhiệm",
    body: (
      <>
        <p>
          Chính sách này áp dụng cho mọi dữ liệu cá nhân được xử lý khi bạn sử dụng nền tảng quản lý học tập EduHub. Đơn vị
          vận hành EduHub là bên kiểm soát và xử lý dữ liệu cá nhân đối với dữ liệu tài khoản; đối với dữ liệu học tập trong
          một khóa học, đơn vị đào tạo và giáo viên phụ trách cùng quyết định mục đích sử dụng.
        </p>
        <p>
          Chính sách được xây dựng theo Luật Bảo vệ dữ liệu cá nhân, Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân, Luật
          An ninh mạng và các quy định liên quan của pháp luật Việt Nam. Văn bản này đồng thời là thông báo xử lý dữ liệu cá
          nhân gửi tới bạn trước khi dữ liệu được xử lý.
        </p>
      </>
    ),
  },
  {
    id: "du-lieu-thu-thap",
    title: "Dữ liệu cá nhân chúng tôi xử lý",
    body: (
      <>
        <ul>
          <li>
            <strong>Dữ liệu tài khoản</strong>: họ tên, địa chỉ email, vai trò (sinh viên / giáo viên), ảnh đại diện nếu bạn
            tải lên. Mật khẩu chỉ được lưu dưới dạng băm một chiều, chúng tôi không biết mật khẩu của bạn.
          </li>
          <li>
            <strong>Dữ liệu từ Google</strong> (khi bạn chọn đăng nhập bằng Google): họ tên, email và ảnh đại diện của tài
            khoản Google. Chúng tôi không nhận mật khẩu Google và không truy cập dữ liệu khác trong tài khoản Google của bạn.
          </li>
          <li>
            <strong>Dữ liệu học tập</strong>: khóa học tham gia, tiến độ bài học, bài nộp và tệp đính kèm, bài làm kiểm tra,
            điểm số, nhận xét của giáo viên, lịch sử chấm điểm.
          </li>
          <li>
            <strong>Nội dung bạn tạo</strong>: bài giảng, tài liệu, thông báo lớp, câu hỏi, sự kiện lịch và ghi chú cá nhân.
          </li>
          <li>
            <strong>Dữ liệu kỹ thuật</strong>: phiên đăng nhập, thời điểm đăng nhập, địa chỉ IP dùng cho giới hạn tần suất
            truy cập và phát hiện lạm dụng, nhật ký thao tác quản trị.
          </li>
        </ul>
        <p>
          EduHub không chủ động thu thập dữ liệu cá nhân nhạy cảm (sức khỏe, tôn giáo, sinh trắc học, tài chính…). Vui lòng
          không đưa các thông tin này vào bài nộp hoặc nội dung khóa học khi không cần thiết.
        </p>
      </>
    ),
  },
  {
    id: "muc-dich",
    title: "Mục đích xử lý",
    body: (
      <ul>
        <li>Tạo, xác thực và bảo vệ tài khoản; gửi mã xác nhận khi đặt lại mật khẩu.</li>
        <li>Cung cấp chức năng dạy và học: hiển thị khóa học, nhận bài nộp, tổ chức kiểm tra, chấm điểm, sổ điểm, lịch.</li>
        <li>Gửi thông báo trong hệ thống về bài tập, đề kiểm tra, điểm số, sự kiện và thông báo lớp.</li>
        <li>Bảo đảm an toàn hệ thống: phát hiện truy cập bất thường, giới hạn tần suất, ghi nhật ký quản trị.</li>
        <li>Thực hiện nghĩa vụ theo quy định pháp luật và giải quyết khiếu nại, tranh chấp.</li>
      </ul>
    ),
  },
  {
    id: "co-so",
    title: "Cơ sở pháp lý và sự đồng ý",
    body: (
      <>
        <p>Chúng tôi xử lý dữ liệu cá nhân trên các cơ sở sau:</p>
        <ul>
          <li>
            <strong>Sự đồng ý của bạn</strong>, được thể hiện bằng việc bạn tự đánh dấu vào ô đồng ý khi đăng ký. Ô này không
            được đánh dấu sẵn; im lặng hoặc không phản hồi không được coi là đồng ý.
          </li>
          <li>
            <strong>Thực hiện thỏa thuận cung cấp Dịch vụ</strong> mà bạn là một bên (Điều khoản sử dụng).
          </li>
          <li>
            <strong>Thực hiện nghĩa vụ theo quy định pháp luật</strong> và yêu cầu của cơ quan nhà nước có thẩm quyền.
          </li>
        </ul>
        <p>
          Bạn có quyền rút lại sự đồng ý bất cứ lúc nào. Việc rút lại không ảnh hưởng tới tính hợp pháp của việc xử lý đã
          thực hiện trước đó, nhưng có thể khiến chúng tôi không thể tiếp tục cung cấp một phần hoặc toàn bộ Dịch vụ.
        </p>
      </>
    ),
  },
  {
    id: "chia-se",
    title: "Ai được tiếp cận dữ liệu của bạn",
    body: (
      <>
        <ul>
          <li>
            <strong>Trong khóa học</strong>: giáo viên phụ trách xem được họ tên, email, bài nộp, bài làm, điểm và tiến độ
            của sinh viên trong khóa học đó. Thành viên cùng khóa học nhìn thấy họ tên và ảnh đại diện của nhau. Sinh viên
            không xem được bài nộp và điểm của sinh viên khác.
          </li>
          <li>
            <strong>Quản trị viên hệ thống</strong>: quản lý tài khoản và có quyền xem nội dung khóa học để hỗ trợ, kiểm tra;
            thao tác quản trị được ghi nhật ký.
          </li>
          <li>
            <strong>Bên xử lý dữ liệu theo ủy quyền</strong>: nhà cung cấp hạ tầng máy chủ và cơ sở dữ liệu, dịch vụ lưu trữ
            tệp và hình ảnh (Cloudinary), dịch vụ bộ nhớ đệm (Upstash Redis), dịch vụ gửi email, và Google (khi bạn dùng đăng
            nhập Google). Các bên này chỉ xử lý dữ liệu để cung cấp dịch vụ kỹ thuật cho EduHub.
          </li>
          <li>
            <strong>Cơ quan nhà nước có thẩm quyền</strong> khi có yêu cầu hợp pháp.
          </li>
        </ul>
        <p>Chúng tôi không bán dữ liệu cá nhân và không chia sẻ dữ liệu cho mục đích quảng cáo, tiếp thị.</p>
      </>
    ),
  },
  {
    id: "chuyen-nuoc-ngoai",
    title: "Lưu trữ và chuyển dữ liệu ra nước ngoài",
    body: (
      <p>
        Một số nhà cung cấp dịch vụ nêu trên đặt máy chủ ngoài lãnh thổ Việt Nam, vì vậy dữ liệu của bạn (ví dụ: tệp đính
        kèm, ảnh đại diện) có thể được lưu trữ và xử lý ở nước ngoài. Việc chuyển dữ liệu được thực hiện theo điều kiện và
        thủ tục mà pháp luật về bảo vệ dữ liệu cá nhân quy định, và chỉ phục vụ các mục đích nêu trong chính sách này.
      </p>
    ),
  },
  {
    id: "cookie",
    title: "Cookie và lưu trữ trên trình duyệt",
    body: (
      <ul>
        <li>
          EduHub chỉ dùng <strong>cookie cần thiết</strong> để duy trì phiên đăng nhập. Cookie này được đặt ở chế độ HttpOnly
          nên mã chạy trên trang không đọc được.
        </li>
        <li>
          Trình duyệt của bạn lưu một số thông tin hiển thị (tên, ảnh đại diện, tùy chọn giao diện) để trang tải nhanh hơn.
        </li>
        <li>EduHub không dùng cookie quảng cáo hay công cụ theo dõi hành vi của bên thứ ba.</li>
      </ul>
    ),
  },
  {
    id: "thoi-gian",
    title: "Thời gian lưu trữ",
    body: (
      <ul>
        <li>
          <strong>Dữ liệu tài khoản</strong>: từ khi bạn đăng ký cho tới khi tài khoản được xóa theo yêu cầu của bạn hoặc
          theo Điều khoản sử dụng.
        </li>
        <li>
          <strong>Dữ liệu học tập</strong> (bài nộp, bài làm, điểm số): trong thời gian khóa học tồn tại và thời hạn lưu trữ
          hồ sơ học tập mà đơn vị đào tạo áp dụng.
        </li>
        <li>
          <strong>Mã xác nhận đặt lại mật khẩu</strong>: hết hiệu lực sau vài phút. <strong>Phiên đăng nhập</strong>: tối đa
          7 ngày hoặc tới khi bạn đăng xuất.
        </li>
        <li>
          <strong>Nhật ký quản trị và nhật ký an toàn</strong>: lưu trong thời hạn cần thiết cho việc bảo đảm an ninh và theo
          quy định pháp luật.
        </li>
      </ul>
    ),
  },
  {
    id: "quyen",
    title: "Quyền của bạn",
    body: (
      <>
        <p>Là chủ thể dữ liệu cá nhân, bạn có các quyền sau theo quy định của pháp luật:</p>
        <ul>
          <li>Được biết về việc xử lý dữ liệu cá nhân của mình.</li>
          <li>Đồng ý hoặc không đồng ý, và rút lại sự đồng ý.</li>
          <li>Truy cập để xem, chỉnh sửa hoặc yêu cầu chỉnh sửa dữ liệu của mình.</li>
          <li>Yêu cầu cung cấp bản sao dữ liệu cá nhân của mình.</li>
          <li>Yêu cầu xóa dữ liệu, hạn chế xử lý hoặc phản đối việc xử lý dữ liệu.</li>
          <li>Khiếu nại, tố cáo, khởi kiện và yêu cầu bồi thường thiệt hại theo quy định của pháp luật.</li>
          <li>Tự bảo vệ hoặc yêu cầu cơ quan, tổ chức có thẩm quyền bảo vệ quyền của mình.</li>
        </ul>
        <p>
          <strong>Cách thực hiện.</strong> Bạn tự xem và sửa họ tên, ảnh đại diện, mật khẩu tại trang “Hồ sơ cá nhân”. Với
          các yêu cầu khác (xóa tài khoản, cung cấp bản sao dữ liệu, hạn chế xử lý…), vui lòng <ContactLine />. Chúng tôi xác
          minh danh tính người yêu cầu và phản hồi trong thời hạn pháp luật quy định.
        </p>
        <p>
          Một số dữ liệu có thể chưa xóa được ngay khi pháp luật yêu cầu lưu trữ hoặc khi dữ liệu là hồ sơ học tập thuộc
          trách nhiệm lưu trữ của đơn vị đào tạo; trong trường hợp đó chúng tôi sẽ nêu rõ lý do.
        </p>
      </>
    ),
  },
  {
    id: "tre-em",
    title: "Dữ liệu cá nhân của trẻ em",
    body: (
      <p>
        Việc xử lý dữ liệu cá nhân của trẻ em luôn được thực hiện theo nguyên tắc bảo vệ quyền và vì lợi ích tốt nhất của
        trẻ. Với người dùng dưới 16 tuổi, việc đăng ký cần có sự đồng ý của cha, mẹ hoặc người giám hộ; với trẻ từ đủ 7 tuổi
        trở lên cần thêm sự đồng ý của chính trẻ. Cha, mẹ hoặc người giám hộ có quyền yêu cầu xem, chỉnh sửa hoặc xóa dữ
        liệu của trẻ. Đơn vị đào tạo tổ chức lớp học cho người dưới 16 tuổi có trách nhiệm thu thập sự đồng ý này.
      </p>
    ),
  },
  {
    id: "bao-mat",
    title: "Biện pháp bảo vệ dữ liệu",
    body: (
      <>
        <ul>
          <li>Mật khẩu được băm một chiều; phiên đăng nhập dùng cookie HttpOnly và có thể thu hồi từ xa.</li>
          <li>Phân quyền theo vai trò và theo từng khóa học; kiểm tra quyền ở máy chủ với mọi yêu cầu.</li>
          <li>Giới hạn tần suất truy cập, kiểm tra nguồn yêu cầu và làm sạch nội dung do người dùng nhập.</li>
          <li>Đổi mật khẩu sẽ đăng xuất mọi thiết bị khác; thao tác quản trị được ghi nhật ký.</li>
        </ul>
        <p>
          Khi phát hiện vi phạm quy định bảo vệ dữ liệu cá nhân, chúng tôi áp dụng biện pháp khắc phục, thông báo cho cơ quan
          chuyên trách trong thời hạn pháp luật quy định và thông báo cho người dùng bị ảnh hưởng.
        </p>
      </>
    ),
  },
  {
    id: "rui-ro",
    title: "Hậu quả, thiệt hại không mong muốn có thể xảy ra",
    body: (
      <p>
        Dù đã áp dụng các biện pháp bảo vệ, không hệ thống nào an toàn tuyệt đối. Rủi ro có thể xảy ra gồm: truy cập trái
        phép do lộ mật khẩu hoặc thiết bị bị chiếm quyền; lộ, mất dữ liệu do sự cố kỹ thuật hoặc tấn công mạng; người có
        quyền trong khóa học sử dụng thông tin sai mục đích. Bạn có thể giảm rủi ro bằng cách dùng mật khẩu mạnh, không dùng
        chung mật khẩu, đăng xuất trên thiết bị công cộng và không chia sẻ thông tin nhạy cảm trong bài nộp.
      </p>
    ),
  },
  {
    id: "thay-doi",
    title: "Thay đổi chính sách",
    body: (
      <p>
        Khi chính sách thay đổi, phiên bản mới được đăng tại trang này kèm ngày hiệu lực. Nếu thay đổi làm phát sinh mục đích
        xử lý mới hoặc loại dữ liệu mới, chúng tôi sẽ thông báo và xin lại sự đồng ý của bạn trước khi áp dụng.
      </p>
    ),
  },
  {
    id: "lien-he",
    title: "Liên hệ về dữ liệu cá nhân",
    body: (
      <p>
        Để thực hiện quyền của mình hoặc phản ánh về việc xử lý dữ liệu cá nhân, vui lòng <ContactLine />. Bạn cũng có quyền
        khiếu nại tới cơ quan chuyên trách bảo vệ dữ liệu cá nhân theo quy định của pháp luật.
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalDocument
      current="/privacy"
      title="Chính sách bảo vệ dữ liệu cá nhân"
      intro={
        <p>
          EduHub tôn trọng quyền riêng tư của bạn. Văn bản này cho bạn biết chúng tôi thu thập dữ liệu gì, dùng vào việc gì,
          ai được tiếp cận, lưu trong bao lâu và bạn có những quyền nào đối với dữ liệu của mình.
        </p>
      }
      highlights={HIGHLIGHTS}
      sections={SECTIONS}
    />
  );
}
