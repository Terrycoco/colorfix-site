export default function headingTag(section) {
  const level = section?.heading_level;
  return /^h[1-6]$/.test(level || "") ? level : "h2";
}
