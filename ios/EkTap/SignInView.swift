import ClerkKitUI
import SwiftUI

/** Sign in or create an account with Clerk's own screens: email, or Google. */
struct SignInView: View {
  @State private var showingAuth = false

  var body: some View {
    VStack(spacing: 24) {
      Spacer()
      Image(systemName: "wave.3.right")
        .font(.system(size: 36, weight: .semibold))
        .foregroundStyle(.white)
        .frame(width: 80, height: 80)
        .background(cardGradient, in: Circle())
      Text("Welcome to EkTap").font(.title.bold())
      Text("Top up your bus card and see your rides.")
        .foregroundStyle(.secondary)
      Spacer()
      Button {
        showingAuth = true
      } label: {
        Text("Sign in or create an account").frame(maxWidth: .infinity).padding(.vertical, 6)
      }
      .buttonStyle(.borderedProminent)
    }
    .padding(24)
    .sheet(isPresented: $showingAuth) {
      AuthView()
    }
  }
}

/** The blue of the EkTap card, as on the website and the Android app. */
let cardGradient = LinearGradient(
  colors: [Color(red: 0.04, green: 0.34, blue: 0.82), Color(red: 0.10, green: 0.45, blue: 0.91)],
  startPoint: .topLeading, endPoint: .bottomTrailing)
