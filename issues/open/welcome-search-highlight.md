# The start page's search: matches highlighted, IntelliJ's matching

The Projects tab's search (js/main.js `showLanding`) keeps the rows that contain every word typed. IntelliJ's recent
projects search is its speed search: it matches parts of words in order (`thrpp` finds threepipe, camel humps), selects
the first match, and highlights the matched fragments in the name and the path. Porting its matcher (`NameUtil`'s
`MinusculeMatcher`) and the highlight would make the two behave alike.
