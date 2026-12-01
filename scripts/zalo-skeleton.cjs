// Chạy trong trang Zalo: trả về khung DOM (thẻ, class, thuộc tính) với mọi nội dung riêng tư đã che.
// Phải tự đủ (không dùng biến ngoài hàm) vì được chuyển thành chuỗi rồi chạy trong trang.
function zaloSkeleton() {
  const KEEP = /^(class|id|role|type|contenteditable|anim-data-id|data-(id|type|component|testid|translate-inner))$/;
  const TEXTUAL = /^(title|alt|aria-label|placeholder)$/;
  // Số dài thường là mã người dùng, mã tin hay số điện thoại: chỉ giữ hình dạng.
  const digits = value => value.replace(/\d/g, '0');
  // Chỉ giữ ký hiệu ngắn không chứa chữ hay số (emoji, mã mặt cười như ":)").
  const text = value => (value.length <= 8 && !/[\p{L}\p{N}]/u.test(value) ? value : `«${value.length}»`);
  const url = value => {
    if (/^(blob|data):/.test(value)) return value.slice(0, value.indexOf(':') + 1);
    try { const u = new URL(value, location.href); return `${u.protocol}//${digits(u.hostname)}/…`; }
    catch { return '«url»'; }
  };
  const attribute = ({ name, value }) => {
    if (KEEP.test(name)) {
      // Giá trị dài hoặc có khoảng trắng có thể là tên, nội dung. Các data-* khác chỉ giữ tên thuộc tính.
      const safe = name === 'class' ? digits(value) : value.length > 40 || /\s/.test(value) ? `«${value.length}»` : digits(value);
      return `${name}="${safe}"`;
    }
    if (TEXTUAL.test(name)) return `${name}="${text(value)}"`;
    if (name === 'src' || name === 'href') return `${name}="${url(value)}"`;
    if (name === 'style' && value.includes('url(')) return 'style="url(…)"';
    return name;
  };
  const shape = (node, depth) => `${node.localName}.${digits(node.getAttribute('class') || '')}`
    + (depth ? `(${[...new Set([...node.children].map(child => shape(child, depth - 1)))].join(',')})` : '');
  const lines = [];
  const walk = (node, depth) => {
    if (lines.length > 6000 || /^(script|style|noscript|path)$/.test(node.localName)) return;
    const own = [...node.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join('');
    lines.push(`${' '.repeat(depth)}<${node.localName} ${[...node.attributes].map(attribute).join(' ')}>${own ? text(own) : ''}`);
    // Danh sách dài (tin nhắn, hội thoại): mỗi kiểu cấu trúc chỉ giữ hai mẫu.
    const seen = new Map();
    for (const child of node.children) {
      const key = shape(child, 3);
      seen.set(key, (seen.get(key) || 0) + 1);
      if (seen.get(key) <= 2) walk(child, depth + 1);
    }
  };
  walk(document.body, 0);
  return lines.join('\n');
}

module.exports = { zaloSkeleton };
