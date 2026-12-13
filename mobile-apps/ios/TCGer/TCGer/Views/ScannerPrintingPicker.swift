import SwiftUI

/// A printing is a version of the same artwork. Keep the edition decision
/// separate from the shortlist of visually similar cards.
struct ScannerPrintingPicker: View {
    let result: CardScanResult
    let selection: CardScanCandidate?
    var confirmed = false
    let onChoose: (CardScanCandidate) -> Void
    @State private var showingChoices = false
    @State private var query = ""

    var body: some View {
        let choices = result.printingChoices
        if !choices.isEmpty {
            Button {
                query = ""
                showingChoices = true
            } label: {
                HStack(spacing: 8) {
                    Image(systemName: "rectangle.stack")
                    Text(title)
                        .font(.subheadline.weight(.medium))
                    Spacer(minLength: 2)
                    Text(selection == nil ? "Choose" : "Change")
                        .font(.subheadline.weight(.semibold))
                    Image(systemName: "chevron.right")
                        .font(.caption.bold())
                }
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(.blue)
            .accessibilityIdentifier(ParityControlID.actionScannerChoosePrinting)
            .accessibilityHint("Check the set, release date and collector number")
            .sheet(isPresented: $showingChoices) {
                NavigationStack {
                    let matches = choices.filter { $0.matchesPrintingSearch(query) }
                    List(matches) { candidate in
                        printingRow(candidate, newest: choices.first?.details.identity.releaseDate)
                    }
                    .overlay {
                        if matches.isEmpty { ContentUnavailableView.search(text: query) }
                    }
                    .navigationTitle("Choose Printing")
                    .navigationBarTitleDisplayMode(.inline)
                    .searchable(text: $query, prompt: "Set, number or year")
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Cancel") { showingChoices = false }
                        }
                    }
                }
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
            }
        }
    }

    private var title: String {
        if selection == nil { return "Printing needed" }
        if !confirmed, selection?.id == result.primary.id, let status = result.printingStatus { return status }
        return "Printing"
    }

    private func printingRow(_ candidate: CardScanCandidate, newest: String?) -> some View {
        let identity = candidate.details.identity
        let selected = candidate.id == selection?.id
        return Button {
            onChoose(candidate)
            showingChoices = false
        } label: {
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text(identity.setName ?? identity.name)
                        .font(.headline)
                    Text(candidate.printingLabel)
                        .font(.subheadline.monospacedDigit())
                    if let date = identity.releaseDate, !date.isEmpty {
                        Text(date == newest ? "Latest · \(date)" : date)
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(.secondary)
                    }
                }
                Spacer()
                if selected {
                    Image(systemName: "checkmark")
                        .font(.headline)
                        .foregroundStyle(.blue)
                }
            }
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
