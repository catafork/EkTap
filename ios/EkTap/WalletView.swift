import ClerkKitUI
import SwiftUI

private let quickAmounts = [10_000, 20_000, 50_000, 100_000]

/** The passenger's card, its balance, adding money and recent rides. Fares are taken on the bus only. */
struct WalletView: View {
  @State private var wallet: Wallet?
  @State private var error: String?
  @State private var notice: String?
  @State private var busy = false
  @State private var linking = false

  var body: some View {
    NavigationStack {
      Group {
        if let wallet {
          if let card = wallet.cards.first {
            cardList(card, wallet)
          } else {
            noCard
          }
        } else if let error {
          ContentUnavailableView {
            Label(error, systemImage: "wifi.exclamationmark")
          } actions: {
            Button("Try again") { Task { await load() } }
          }
        } else {
          ProgressView()
        }
      }
      .navigationTitle("EkTap")
      .toolbar {
        ToolbarItem(placement: .topBarTrailing) { UserButton() }
      }
      .sheet(isPresented: $linking) {
        LinkCardView { Task { await load() } }
      }
      .alert(notice ?? "", isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } })) {}
    }
    .task { await load() }
  }

  private func cardList(_ card: Card, _ wallet: Wallet) -> some View {
    List {
      Section {
        CardFace(card: card).listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
      }
      Section("Add money") {
        if card.blocked {
          Text("This card is blocked, so it can't be topped up.").foregroundStyle(.red)
        } else {
          LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())]) {
            ForEach(quickAmounts, id: \.self) { paisa in
              Button("+ \(rupees(paisa))") { Task { await topUp(card, paisa) } }
                .buttonStyle(.bordered)
                .frame(maxWidth: .infinity)
                .disabled(busy)
            }
          }
          .padding(.vertical, 4)
        }
      }
      Section("Activity") {
        let items = activity(wallet, card.id)
        if items.isEmpty {
          Text("No rides or top-ups yet.").foregroundStyle(.secondary)
        }
        ForEach(items) { item in
          HStack {
            VStack(alignment: .leading) {
              Text(item.title)
              Text(item.subtitle).font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            Text(item.amount).foregroundStyle(item.isTopUp ? .green : .primary).monospacedDigit()
          }
        }
      }
    }
    .refreshable { await load() }
  }

  private var noCard: some View {
    ContentUnavailableView {
      Label("Link your EkTap card", systemImage: "creditcard")
    } description: {
      Text("Type the number printed on your card to top it up from this phone.")
    } actions: {
      Button("Type card number") { linking = true }.buttonStyle(.borderedProminent)
    }
  }

  private func load() async {
    do {
      wallet = try await WalletAPI.wallet()
      error = nil
    } catch {
      self.error = error.localizedDescription
    }
  }

  private func topUp(_ card: Card, _ paisa: Int) async {
    busy = true
    defer { busy = false }
    do {
      let balance = try await WalletAPI.topUp(cardId: card.id, amountPaisa: paisa)
      notice = "Added \(rupees(paisa)). Balance \(rupees(balance))"
      await load()
    } catch {
      notice = error.localizedDescription
    }
  }
}

private struct CardFace: View {
  let card: Card

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack {
        Text("EkTap card").font(.headline)
        Spacer()
        Text(tierName(card.tier)).font(.caption.bold())
          .padding(.horizontal, 10).padding(.vertical, 4)
          .background(.white.opacity(0.2), in: Capsule())
      }
      Spacer()
      Text("Balance").font(.subheadline).opacity(0.8)
      Text(rupees(card.balancePaisa)).font(.largeTitle.bold()).monospacedDigit()
      Text(cardNumber(card.number)).font(.callout.monospaced()).opacity(0.8)
      if card.blocked {
        Text("Blocked").font(.caption.bold()).padding(.horizontal, 10).padding(.vertical, 4)
          .background(.red, in: Capsule())
      }
    }
    .foregroundStyle(.white)
    .padding(20)
    .frame(maxWidth: .infinity, minHeight: 190, alignment: .leading)
    .background(cardGradient, in: RoundedRectangle(cornerRadius: 20))
  }
}

private func tierName(_ tier: String) -> String {
  switch tier {
  case "STUDENT": "Student"
  case "SENIOR": "Senior"
  default: "Regular"
  }
}

private struct ActivityItem: Identifiable {
  let id: String
  let title: String
  let subtitle: String
  let amount: String
  let isTopUp: Bool
  let sortAt: String
}

/** Top-ups and rides on one card, newest first. */
private func activity(_ wallet: Wallet, _ cardId: String) -> [ActivityItem] {
  let topUps = wallet.topUps.enumerated().filter { $0.element.cardId == cardId }.map { i, t in
    ActivityItem(
      id: "t\(i)-\(t.at)", title: "Top-up", subtitle: whenText(t.at), amount: "+\(rupees(t.amountPaisa))",
      isTopUp: true, sortAt: t.at)
  }
  let rides = wallet.trips.filter { $0.cardId == cardId }.map { trip in
    ActivityItem(
      id: trip.id, title: trip.routeName,
      subtitle: trip.farePaisa == nil
        ? "On the bus now · \(trip.operatorName)" : "\(whenText(trip.startedAt)) · \(trip.operatorName)",
      amount: trip.farePaisa.map { "-\(rupees($0))" } ?? "", isTopUp: false, sortAt: trip.startedAt)
  }
  // ISO times in UTC sort as text.
  return (topUps + rides).sorted { $0.sortAt > $1.sortAt }
}

/** Link a card by the number printed on it. */
private struct LinkCardView: View {
  let onLinked: () -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var number = ""
  @State private var busy = false
  @State private var error: String?

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Card number", text: $number)
            .font(.body.monospaced())
            .textInputAutocapitalization(.characters)
            .autocorrectionDisabled()
            .onChange(of: number) { _, text in
              number = String(text.uppercased().filter { $0.isLetter || $0.isNumber || $0 == " " }.prefix(29))
            }
        } footer: {
          Text("The number on your EkTap card. One card per account: linking a new one replaces the old.")
        }
        if let error {
          Text(error).foregroundStyle(.red)
        }
      }
      .navigationTitle("Type your card number")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button("Link") { Task { await link() } }
            .disabled(busy || number.filter { $0 != " " }.count < 4)
        }
      }
    }
  }

  private func link() async {
    busy = true
    defer { busy = false }
    do {
      try await WalletAPI.linkCard(number: number.replacingOccurrences(of: " ", with: ""))
      onLinked()
      dismiss()
    } catch {
      self.error = error.localizedDescription
    }
  }
}
