import ClerkKit
import Foundation

struct Wallet: Decodable {
  let topUpLimits: TopUpLimits
  let cards: [Card]
  let trips: [Trip]
  let topUps: [TopUp]
}

struct TopUpLimits: Decodable {
  let minPaisa: Int
  let maxPaisa: Int
}

struct Card: Decodable, Identifiable {
  let id: String
  let number: String
  let tier: String
  let blocked: Bool
  let balancePaisa: Int
}

struct Trip: Decodable, Identifiable {
  let id: String
  let cardId: String
  let status: String
  let startedAt: String
  let endedAt: String?
  let farePaisa: Int?
  let routeName: String
  let operatorName: String
}

struct TopUp: Decodable {
  let cardId: String
  let amountPaisa: Int
  let at: String
}

/** A failed call, said the way a passenger reads it. */
struct WalletError: LocalizedError {
  let errorDescription: String?
}

/** /api/wallet on the EkTap server, called with the signed-in passenger's Clerk session token. */
enum WalletAPI {
  static func wallet() async throws -> Wallet {
    try await call("wallet")
  }

  static func linkCard(number: String) async throws {
    struct Linked: Decodable { let id: String }
    let _: Linked = try await call("wallet/cards", body: ["number": number])
  }

  /** One request id per tap, so a retry never adds the money twice. */
  static func topUp(cardId: String, amountPaisa: Int) async throws -> Int {
    struct Result: Decodable { let balancePaisa: Int }
    let body: [String: Any] = [
      "cardId": cardId, "amountPaisa": amountPaisa, "requestId": UUID().uuidString.lowercased(),
    ]
    let result: Result = try await call("wallet/topups", body: body)
    return result.balancePaisa
  }

  private static func call<T: Decodable>(_ path: String, body: [String: Any]? = nil) async throws -> T {
    guard let token = try? await Clerk.shared.session?.getToken() else {
      throw WalletError(errorDescription: "Please sign in again.")
    }
    var request = URLRequest(url: Config.apiURL.appending(path: path))
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    if let body {
      request.httpMethod = "POST"
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.httpBody = try JSONSerialization.data(withJSONObject: body)
    }
    let data: Data
    let response: URLResponse
    do {
      (data, response) = try await URLSession.shared.data(for: request)
    } catch {
      throw WalletError(errorDescription: "No internet connection. Try again.")
    }
    guard let status = (response as? HTTPURLResponse)?.statusCode, status < 300 else {
      let code = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
      throw WalletError(errorDescription: message(code))
    }
    return try JSONDecoder().decode(T.self, from: data)
  }

  private static func message(_ code: String?) -> String {
    switch code {
    case "WRONG_ROLE": "This app is for passengers. Bus owners and admins use the website."
    case "BAD_CARD_NUMBER": "That doesn't look like a card number."
    case "CARD_TAKEN": "This card is linked to another account."
    case "CARD_BLOCKED": "This card is blocked. Ask EkTap for help."
    case "BAD_TOP_UP": "Choose an amount from Rs 10 to Rs 5,000."
    case "NOT_YOUR_CARD": "That card isn't linked to your account."
    case "NOT_SIGNED_IN": "Please sign in again."
    default: "Something went wrong. Try again."
    }
  }
}
