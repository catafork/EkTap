import Foundation

enum Config {
  /** The EkTap server; the same /api/wallet calls the website and the Android app make. */
  static let apiURL = URL(string: "https://ektap-two.vercel.app/api/")!
  /** Clerk signs passengers in. A publishable key is public; the secret key stays on the server. */
  static let clerkPublishableKey = "pk_test_c3VpdGVkLXRhcGlyLTYyNzEuY2xlcmsuYWNjb3VudHMuZGV2JA"
}
