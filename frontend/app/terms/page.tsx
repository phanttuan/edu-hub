import Link from "next/link";
import { GraduationCap, Lock, PenLine } from "lucide-react";
import LegalDocument, { ContactLine, type LegalHighlight, type LegalSection } from "../components/legal/LegalDocument";

export const metadata = {
  title: "EduHub | Điều khoản sử dụng",
  description: "Điều khoản sử dụng nền tảng quản lý học tập EduHub.",
};

const PrivacyLink = () => (
  <Link href="/privacy" className="font-semibold text-blue-600 hover:underline">
    Chính sách bảo vệ dữ liệu cá nhân
  </Link>
);

const HIGHLIGHTS: LegalHighlight[] = [
  {
    icon: Lock,
    title: "Tài khoản của riêng bạn",
    text: "Mỗi người một tài khoản; bạn giữ bí mật mật khẩu và chịu trách nhiệm về hoạt động của nó.",
  },
  {
    icon: PenLine,
    title: "Nội dung vẫn thuộc về bạn",
    text: "Bạn giữ quyền với bài giảng, bài nộp của mình; EduHub chỉ lưu trữ và hiển thị trong đúng khóa học.",
  },
  {
    icon: GraduationCap,
    title: "Học tập trung thực",
    text: "Không nộp bài của người khác, không làm bài thay, không chia sẻ đề và đáp án khi chưa được phép.",
  },
];

const SECTIONS: LegalSection[] = [
  {
    id: "chap-nhan",
    title: "Chấp nhận điều khoản",
    body: (
      <>
        <p>
          Điều khoản sử dụng này (“<strong>Điều khoản</strong>”) là thỏa thuận giữa bạn và đơn vị vận hành nền tảng quản lý
          học tập EduHub (“<strong>EduHub</strong>”, “<strong>chúng tôi</strong>”), điều chỉnh việc bạn truy cập và sử dụng
          website, ứng dụng và các tính năng của EduHub (“<strong>Dịch vụ</strong>”).
        </p>
        <p>
          Khi tạo tài khoản (bằng email hoặc bằng tài khoản Google) và tự đánh dấu vào ô “Tôi đã đọc và đồng ý”, bạn xác nhận đã
          đọc, hiểu và đồng ý với Điều khoản này. Việc đồng ý được thực hiện bằng phương tiện điện tử và có giá trị theo
          quy định của Luật Giao dịch điện tử. Nếu không đồng ý, vui lòng không đăng ký hoặc ngừng sử dụng Dịch vụ.
        </p>
      </>
    ),
  },
  {
    id: "dinh-nghia",
    title: "Giải thích từ ngữ",
    body: (
      <ul>
        <li>
          <strong>Người dùng</strong>: cá nhân có tài khoản trên EduHub, gồm sinh viên, giáo viên và quản trị viên.
        </li>
        <li>
          <strong>Khóa học</strong>: không gian học tập do giáo viên tạo, gồm bài học, tài liệu, bài tập, đề kiểm tra, thông
          báo, lịch và sổ điểm.
        </li>
        <li>
          <strong>Nội dung người dùng</strong>: mọi thông tin, tệp, bài giảng, bài nộp, bài làm, nhận xét mà người dùng tạo
          hoặc tải lên Dịch vụ.
        </li>
        <li>
          <strong>Đơn vị đào tạo</strong>: trường học, khoa, trung tâm hoặc tổ chức sử dụng EduHub để tổ chức dạy và học.
        </li>
      </ul>
    ),
  },
  {
    id: "tai-khoan",
    title: "Đăng ký và bảo mật tài khoản",
    body: (
      <>
        <ul>
          <li>Bạn cung cấp thông tin chính xác, đầy đủ khi đăng ký (họ tên, email, vai trò) và cập nhật khi có thay đổi.</li>
          <li>
            Mỗi người chỉ sử dụng tài khoản của chính mình. Bạn chịu trách nhiệm giữ bí mật mật khẩu và chịu trách nhiệm về
            mọi hoạt động diễn ra dưới tài khoản của mình.
          </li>
          <li>
            Khi nghi ngờ tài khoản bị truy cập trái phép, hãy đổi mật khẩu ngay (hệ thống sẽ đăng xuất các thiết bị khác)
            và báo cho chúng tôi.
          </li>
          <li>Không được đăng ký vai trò giáo viên khi bạn không có quyền giảng dạy tại đơn vị đào tạo liên quan.</li>
        </ul>
        <p>
          <strong>Độ tuổi.</strong> Người dưới 16 tuổi chỉ được đăng ký và sử dụng Dịch vụ khi có sự đồng ý của cha, mẹ hoặc
          người giám hộ theo quy định của pháp luật về trẻ em và bảo vệ dữ liệu cá nhân. Người chưa thành niên sử dụng Dịch vụ
          trong phạm vi năng lực hành vi dân sự mà Bộ luật Dân sự cho phép.
        </p>
      </>
    ),
  },
  {
    id: "vai-tro",
    title: "Vai trò và phạm vi sử dụng",
    body: (
      <ul>
        <li>
          <strong>Sinh viên</strong> tham gia khóa học bằng mã mời, xem nội dung, nộp bài, làm bài kiểm tra và xem điểm của
          chính mình.
        </li>
        <li>
          <strong>Giáo viên</strong> tạo và quản lý khóa học, nội dung, bài tập, đề kiểm tra, chấm điểm và quản lý thành
          viên khóa học do mình phụ trách.
        </li>
        <li>
          <strong>Quản trị viên</strong> quản lý tài khoản và khóa học ở mức hệ thống (khóa / mở khóa tài khoản, đổi trạng
          thái khóa học) và chỉ có quyền xem bên trong khóa học; mọi thao tác quản trị được ghi nhật ký.
        </li>
      </ul>
    ),
  },
  {
    id: "quy-tac",
    title: "Quy tắc sử dụng và hành vi bị cấm",
    body: (
      <>
        <p>Khi sử dụng Dịch vụ, bạn cam kết tuân thủ pháp luật Việt Nam, trong đó có Luật An ninh mạng, và không:</p>
        <ul>
          <li>
            Đăng tải, truyền đưa thông tin vi phạm pháp luật: chống phá Nhà nước; xúc phạm danh dự, nhân phẩm, vu khống;
            kích động bạo lực; khiêu dâm, đồi trụy; thông tin sai sự thật gây hoang mang hoặc xâm phạm quyền, lợi ích hợp
            pháp của tổ chức, cá nhân khác.
          </li>
          <li>Tải lên mã độc, tệp gây hại; dò quét, tấn công, can thiệp trái phép vào hệ thống, dữ liệu hoặc tài khoản khác.</li>
          <li>Mạo danh người khác; dùng chung, mua bán, chuyển nhượng tài khoản.</li>
          <li>
            Gian lận học thuật: nộp bài của người khác, làm bài thay, chia sẻ đề hoặc đáp án kiểm tra khi chưa được giáo
            viên cho phép.
          </li>
          <li>Thu thập dữ liệu cá nhân của người dùng khác hoặc sử dụng vào mục đích ngoài hoạt động dạy và học.</li>
          <li>Tải lên nội dung xâm phạm quyền tác giả, quyền liên quan hoặc bí mật của bên thứ ba.</li>
          <li>Dùng công cụ tự động gửi yêu cầu với tần suất gây quá tải hoặc né tránh giới hạn kỹ thuật của Dịch vụ.</li>
        </ul>
      </>
    ),
  },
  {
    id: "noi-dung",
    title: "Nội dung người dùng và quyền sở hữu trí tuệ",
    body: (
      <>
        <p>
          Bạn giữ nguyên quyền sở hữu trí tuệ đối với nội dung do mình tạo ra. Bạn chịu trách nhiệm về tính hợp pháp của nội
          dung và cam kết có đủ quyền để tải nội dung đó lên theo Luật Sở hữu trí tuệ.
        </p>
        <p>
          Để Dịch vụ hoạt động, bạn cho phép EduHub lưu trữ, sao lưu, xử lý kỹ thuật và hiển thị nội dung của bạn cho những
          người có quyền xem trong khóa học tương ứng (ví dụ: giáo viên xem bài nộp của sinh viên; sinh viên xem bài giảng
          của giáo viên). Chúng tôi không dùng nội dung của bạn cho mục đích quảng cáo và không bán nội dung đó.
        </p>
        <p>
          Chúng tôi có thể gỡ hoặc hạn chế truy cập nội dung vi phạm Điều khoản hoặc pháp luật, hoặc khi có yêu cầu hợp pháp
          của chủ thể quyền hay cơ quan nhà nước có thẩm quyền.
        </p>
        <p>
          Tên gọi, logo, giao diện và mã nguồn của EduHub thuộc quyền của đơn vị vận hành. Bạn không được sao chép, sửa đổi
          hoặc khai thác thương mại khi chưa có sự đồng ý bằng văn bản.
        </p>
      </>
    ),
  },
  {
    id: "danh-gia",
    title: "Bài tập, kiểm tra và điểm số",
    body: (
      <ul>
        <li>
          EduHub là công cụ hỗ trợ tổ chức dạy và học. Hạn nộp, số lượt làm bài, cách tính điểm, việc cho xem đáp án và kết
          quả đánh giá do giáo viên và đơn vị đào tạo quyết định.
        </li>
        <li>
          Bài kiểm tra được chấm tự động theo đáp án giáo viên thiết lập; giáo viên có thể điều chỉnh điểm và mọi thay đổi
          được lưu trong lịch sử điểm.
        </li>
        <li>
          Điểm trên EduHub chỉ có giá trị chính thức khi được đơn vị đào tạo công nhận theo quy chế của đơn vị đó. Khiếu nại
          về điểm số được gửi tới giáo viên phụ trách hoặc đơn vị đào tạo.
        </li>
      </ul>
    ),
  },
  {
    id: "cham-dut",
    title: "Tạm khóa và chấm dứt tài khoản",
    body: (
      <>
        <p>
          Bạn có thể ngừng sử dụng Dịch vụ bất cứ lúc nào và yêu cầu xóa tài khoản theo <PrivacyLink />.
        </p>
        <p>
          Chúng tôi có thể tạm khóa hoặc chấm dứt tài khoản khi bạn vi phạm Điều khoản, vi phạm pháp luật, gây rủi ro an
          toàn cho hệ thống hoặc theo yêu cầu của cơ quan nhà nước có thẩm quyền. Trừ trường hợp khẩn cấp hoặc pháp luật
          không cho phép, bạn sẽ được thông báo lý do và có quyền phản hồi.
        </p>
        <p>
          Sau khi tài khoản bị chấm dứt, dữ liệu học tập gắn với khóa học (bài nộp, điểm số) có thể tiếp tục được lưu theo
          yêu cầu lưu trữ hồ sơ của đơn vị đào tạo và theo thời hạn nêu trong <PrivacyLink />.
        </p>
      </>
    ),
  },
  {
    id: "trach-nhiem",
    title: "Tính sẵn sàng của Dịch vụ và giới hạn trách nhiệm",
    body: (
      <>
        <p>
          Chúng tôi nỗ lực duy trì Dịch vụ ổn định, an toàn nhưng không cam kết Dịch vụ không bao giờ gián đoạn hoặc không có
          lỗi. Dịch vụ có thể tạm ngừng để bảo trì, nâng cấp hoặc do sự cố ngoài khả năng kiểm soát (mất kết nối, sự cố của
          nhà cung cấp hạ tầng, sự kiện bất khả kháng).
        </p>
        <p>
          Trong phạm vi pháp luật cho phép, EduHub không chịu trách nhiệm đối với thiệt hại phát sinh từ: nội dung do người
          dùng đăng tải; việc bạn để lộ mật khẩu; hoặc việc sử dụng Dịch vụ trái với Điều khoản này. Bạn nên tự lưu bản sao
          các bài làm và tài liệu quan trọng.
        </p>
        <p>
          Không nội dung nào trong Điều khoản này loại trừ hoặc hạn chế trách nhiệm mà pháp luật không cho phép loại trừ,
          cũng như quyền của người tiêu dùng theo Luật Bảo vệ quyền lợi người tiêu dùng.
        </p>
      </>
    ),
  },
  {
    id: "du-lieu",
    title: "Dữ liệu cá nhân",
    body: (
      <p>
        Việc thu thập, sử dụng và bảo vệ dữ liệu cá nhân của bạn được mô tả trong <PrivacyLink />, là một phần không tách rời
        của Điều khoản này. Việc đồng ý với Điều khoản không thay thế cho sự đồng ý xử lý dữ liệu cá nhân; hai nội dung được
        trình bày riêng để bạn xem xét.
      </p>
    ),
  },
  {
    id: "thay-doi",
    title: "Sửa đổi Điều khoản",
    body: (
      <p>
        Chúng tôi có thể cập nhật Điều khoản để phù hợp với thay đổi của Dịch vụ hoặc pháp luật. Phiên bản mới được đăng tại
        trang này kèm ngày hiệu lực. Với thay đổi quan trọng ảnh hưởng tới quyền và nghĩa vụ của bạn, chúng tôi thông báo
        trước qua email hoặc thông báo trong hệ thống. Nếu bạn không đồng ý với phiên bản mới, bạn có quyền ngừng sử dụng và
        yêu cầu xóa tài khoản.
      </p>
    ),
  },
  {
    id: "luat-ap-dung",
    title: "Luật áp dụng và giải quyết tranh chấp",
    body: (
      <p>
        Điều khoản này được điều chỉnh bởi pháp luật nước Cộng hòa xã hội chủ nghĩa Việt Nam. Tranh chấp phát sinh trước hết
        được giải quyết bằng thương lượng, hòa giải. Nếu không đạt được thỏa thuận, tranh chấp được giải quyết tại Tòa án
        nhân dân có thẩm quyền theo quy định của pháp luật tố tụng dân sự.
      </p>
    ),
  },
  {
    id: "lien-he",
    title: "Liên hệ",
    body: (
      <p>
        Mọi câu hỏi, khiếu nại hoặc báo cáo vi phạm liên quan tới Điều khoản này, vui lòng <ContactLine />.
      </p>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalDocument
      current="/terms"
      title="Điều khoản sử dụng"
      intro={
        <p>
          Vui lòng đọc kỹ trước khi tạo tài khoản. Văn bản này nêu quyền và nghĩa vụ của bạn khi sử dụng EduHub — nền tảng
          quản lý học tập kết nối giáo viên và sinh viên.
        </p>
      }
      highlights={HIGHLIGHTS}
      sections={SECTIONS}
    />
  );
}
