import ClerkKit
import SwiftUI

@main
struct EkTapApp: App {
  init() {
    Clerk.configure(publishableKey: Config.clerkPublishableKey)
  }

  var body: some Scene {
    WindowGroup {
      ContentView()
        .environment(Clerk.shared)
    }
  }
}

struct ContentView: View {
  @Environment(Clerk.self) private var clerk

  var body: some View {
    if !clerk.isLoaded {
      ProgressView()
    } else if clerk.user == nil {
      SignInView()
    } else {
      WalletView()
    }
  }
}
