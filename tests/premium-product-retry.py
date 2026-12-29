from pathlib import Path
import re
import subprocess
import tempfile
p=Path(__file__).resolve().parent.parent / 'safari/Dark Light/Dark Light/ProStore.swift'
source=p.read_text()
method=re.search(r'    func loadProductIfNeeded\(\) async \{.*?\n    \}',source,re.S).group(0)
mock='''import Foundation
let proProductIdentifier = "darklight.pro"
@MainActor struct Product {
    enum Failure: Error { case unavailable }
    static var calls = 0
    static func products(for ids: [String]) async throws -> [Product] {
        precondition(ids == [proProductIdentifier])
        calls += 1
        switch calls {
        case 1: throw Failure.unavailable
        case 2: return []
        default: return [Product()]
        }
    }
}
@MainActor final class TestStore {
    var isPro = false
    var isLoading = false
    var product: Product?
'''+method+'''
}
@main struct Harness {
    @MainActor static func main() async {
        let s = TestStore()
        await s.loadProductIfNeeded()
        precondition(s.product == nil && !s.isLoading && Product.calls == 1)
        await s.loadProductIfNeeded()
        precondition(s.product == nil && !s.isLoading && Product.calls == 2)
        await s.loadProductIfNeeded()
        precondition(s.product != nil && !s.isLoading && Product.calls == 3)
        await s.loadProductIfNeeded()
        precondition(Product.calls == 3)
        let pro = TestStore()
        pro.isPro = true
        await pro.loadProductIfNeeded()
        precondition(Product.calls == 3)
        print("PASS: throw → empty response → successful retry; already loaded and entitled guard")
    }
}
'''
with tempfile.TemporaryDirectory(prefix='dark-light-store-retry-') as directory:
    root = Path(directory)
    source = root / 'harness.swift'
    executable = root / 'retry-harness'
    source.write_text(mock)
    subprocess.run(['swiftc', '-parse-as-library', str(source), '-o', str(executable)], check=True)
    subprocess.run([str(executable)], check=True)
