---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
"karasu-skills": patch
---

Two services that call each other through their domains get the `cyclic-dependency` warning. An edge from a domain to a domain of another service counts as an edge between the two services, and an edge into the inside of another node (`-> Shop.Payment.Billing`) as an edge to that node. The warning names the edges such a cycle runs through, and `check --format json` lists them in `params.via`. Nothing changes in the diagrams: the lines gathered from domain edges stay amber, and only a cycle written directly between the nodes is red. Two written cycles that domain edges join now give one warning in place of two (#4417).
