import Foundation

/** Paisa to "Rs 1,234.50" (or "Rs 200" for whole rupees). Money stays in paisa until this point. */
func rupees(_ paisa: Int) -> String {
  let whole = indianGrouping(paisa / 100)
  let rest = abs(paisa % 100)
  return rest == 0 ? "Rs \(whole)" : "Rs \(whole).\(String(format: "%02d", rest))"
}

/** 100000 to "1,00,000", as the website's en-IN format: the last three digits, then pairs. */
private func indianGrouping(_ rupees: Int) -> String {
  let sign = rupees < 0 ? "-" : ""
  var digits = String(abs(rupees))
  guard digits.count > 3 else { return sign + digits }
  let last = String(digits.suffix(3))
  digits.removeLast(3)
  var pairs: [String] = []
  while !digits.isEmpty {
    pairs.insert(String(digits.suffix(2)), at: 0)
    digits.removeLast(min(2, digits.count))
  }
  return sign + pairs.joined(separator: ",") + "," + last
}

/** "04DE000000000001" to "04DE 0000 0000 0001". */
func cardNumber(_ number: String) -> String {
  stride(from: 0, to: number.count, by: 4).map { start in
    let from = number.index(number.startIndex, offsetBy: start)
    return String(number[from..<(number.index(from, offsetBy: 4, limitedBy: number.endIndex) ?? number.endIndex)])
  }.joined(separator: " ")
}

private let isoParser: ISO8601DateFormatter = {
  let parser = ISO8601DateFormatter()
  parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  return parser
}()

/** "2026-12-20T09:30:00.000Z" to "20 Dec, 3:15 PM" in the phone's time zone. */
func whenText(_ iso: String) -> String {
  guard let date = isoParser.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) else { return iso }
  return date.formatted(.dateTime.day().month(.abbreviated).hour().minute())
}
