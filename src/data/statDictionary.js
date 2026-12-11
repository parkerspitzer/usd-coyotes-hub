/**
 * USD Coyotes Athletics — Plain-English Sports Data Dictionary
 *
 * Comprehensive, novice-friendly reference covering cross-sport analytics
 * and sport-specific metrics across Football, Men's Basketball, Women's
 * Basketball, Women's Volleyball, and Women's Soccer.
 *
 * Each entry follows:
 * {
 *   id: string,
 *   abbr: string,
 *   aliases: string[],
 *   name: string,
 *   sports: string[],          // ['general'] or subset of ['football','mbb','wbb','wvb','wsoc']
 *   category: string,
 *   short: string,             // <=140 chars, single plain-English tooltip sentence
 *   plainEnglish: string,      // 2 concise sentences: what it measures + why it matters
 *   formula?: string,
 *   benchmark?: string,
 *   higherIsBetter?: true | false | 'context',
 * }
 */

export const STAT_SPORTS = [
  { id: 'all', label: 'All Sports' },
  { id: 'general', label: 'General' },
  { id: 'football', label: 'Football' },
  { id: 'mbb', label: "Men's Basketball" },
  { id: 'wbb', label: "Women's Basketball" },
  { id: 'wvb', label: "Women's Volleyball" },
  { id: 'wsoc', label: "Women's Soccer" },
];

export const STAT_CATEGORIES = [
  'Core & Cross-Sport',
  'Efficiency & Tempo',
  'Shooting & Scoring',
  'Playmaking & Ball Security',
  'Rebounding & Rotation',
  'Offense & Drives',
  'Passing, Rushing & Receiving',
  'Defense & Havoc',
  'Special Teams',
  'Attack & Efficiency',
  'Serve, Receive & Defense',
  'Match Flow & Sets',
  'Expected Goals & Attack',
  'Goalkeeping & Standings',
];

export const STAT_DICTIONARY = [
  // ===========================================================================
  // GENERAL / CROSS-SPORT
  // ===========================================================================
  {
    id: 'impactIndex',
    abbr: 'Impact',
    aliases: ['Impact Index', 'Impact Idx', 'Role Impact', 'Role Impact Index', 'All-Around Impact', 'Create Idx'],
    name: 'Role Impact Index',
    sports: ['general', 'football', 'mbb', 'wbb', 'wvb', 'wsoc'],
    category: 'Core & Cross-Sport',
    short: 'A 0–100 score measuring how well a player performs the jobs expected of their position.',
    plainEnglish:
      'Grades each athlete on a 0–100 scale against peers in the same role, weighing efficiency, volume, defense, and reliability rather than raw scoring alone. It lets fans compare a libero, defender, or playmaker fairly alongside high-volume scorers.',
    formula: 'Weighted blend of role-specific pillar percentiles (0–100)',
    benchmark: '50 = roster average · 70+ = strong starter · 85+ = all-conference caliber',
    higherIsBetter: true,
  },
  {
    id: 'pythagorean',
    abbr: 'Pyth Win%',
    aliases: ['Pythagorean', 'Pyth', 'Expected Wins', 'Exp. Win%', 'Pythagorean Win Expectancy', 'Pythagorean Win %'],
    name: 'Pythagorean Win Expectancy',
    sports: ['general', 'football', 'mbb', 'wbb', 'wvb', 'wsoc'],
    category: 'Core & Cross-Sport',
    short: 'Estimates how many games a team should win based on points scored versus points allowed.',
    plainEnglish:
      'Uses total points, goals, or sets won and lost to estimate a team’s true win rate, smoothing out the luck of close finishes. Teams with a higher expected win rate than actual record often bounce back over the rest of the season.',
    formula: 'PointsFor^exp / (PointsFor^exp + PointsAgainst^exp)',
    benchmark: '50% = even scoring margin · 65%+ = conference contender',
    higherIsBetter: true,
  },
  {
    id: 'luckDelta',
    abbr: 'Luck',
    aliases: ['Luck Delta', 'Record vs. Expected', 'Win Luck', 'Actual vs Expected', 'Record vs Expected'],
    name: 'Record vs. Expected',
    sports: ['general', 'football', 'mbb', 'wbb', 'wvb', 'wsoc'],
    category: 'Core & Cross-Sport',
    short: 'The gap between a team’s actual wins and what its scoring margin predicts.',
    plainEnglish:
      'Subtracts Pythagorean expected wins from actual wins to show whether a team has outperformed or underperformed its scoring margin. Positive values mean the team is winning tight games; negative values suggest tough breaks in close finishes.',
    formula: 'Actual Wins − Expected Wins',
    benchmark: '−1.0 to +1.0 = normal variance · Beyond ±2.0 = notable close-game swing',
    higherIsBetter: 'context',
  },
  {
    id: 'winProb',
    abbr: 'Win Prob',
    aliases: ['Win Probability', 'WP', 'Projected Win Prob', 'Win%'],
    name: 'Win Probability',
    sports: ['general', 'football', 'mbb', 'wbb', 'wvb', 'wsoc'],
    category: 'Core & Cross-Sport',
    short: 'The estimated percentage chance a team wins a matchup based on season efficiency and venue.',
    plainEnglish:
      'Converts the gap in team efficiency ratings and home-court or home-field advantage into a percentage chance of winning. It is a pregame baseline for how evenly matched two opponents are, not a guarantee.',
    formula: 'Logistic model of efficiency gap + home-venue adjustment',
    benchmark: '50% = toss-up · 60–70% = clear favorite · 75%+ = heavy favorite',
    higherIsBetter: true,
  },
  {
    id: 'rollingForm',
    abbr: 'Rolling Avg',
    aliases: ['Rolling Form', 'Moving Average', '5-Gm Rolling', '3-Gm Rolling', '5-Match Rolling', 'Rolling'],
    name: 'Rolling Form (Moving Average)',
    sports: ['general', 'football', 'mbb', 'wbb', 'wvb', 'wsoc'],
    category: 'Core & Cross-Sport',
    short: 'A team’s average performance over its last 3 to 5 games to show current momentum.',
    plainEnglish:
      'Tracks a stat across a sliding window of recent contests instead of the entire season. Comparing the rolling line to the season average shows whether the Coyotes are heating up or cooling down.',
    formula: 'Mean of the most recent N games (typically 3 or 5)',
    benchmark: 'Above season average = improving form · Below = recent dip',
    higherIsBetter: 'context',
  },
  {
    id: 'consistency',
    abbr: 'Consist.',
    aliases: ['Consistency', 'Consistency Score', 'Reliability', 'Reliability Pillar'],
    name: 'Consistency Score',
    sports: ['general', 'football', 'mbb', 'wbb', 'wvb', 'wsoc'],
    category: 'Core & Cross-Sport',
    short: 'Measures how steady a player’s game-to-game production is on a 0–100 scale.',
    plainEnglish:
      'Looks at how much a player’s output fluctuates from one game to the next relative to their average. High consistency means coaches can count on a reliable floor every night rather than boom-or-bust swings.',
    formula: '100 × (1 − Coefficient of Variation), bounded 0–100',
    benchmark: '50–65 = typical · 75+ = highly dependable game to game',
    higherIsBetter: true,
  },
  {
    id: 'shannonEntropy',
    abbr: 'Balance',
    aliases: ['distributionBalance', 'Entropy', 'Shannon Entropy', 'Scoring Balance', 'Distribution Balance', 'Attack Balance'],
    name: 'Attack / Scoring Balance',
    sports: ['general', 'football', 'mbb', 'wbb', 'wvb', 'wsoc'],
    category: 'Core & Cross-Sport',
    short: 'Shows how evenly a team spreads points, shots, or attacks across its lineup (0–100%).',
    plainEnglish:
      'Uses Shannon entropy to measure whether offense comes from one star or a balanced group of contributors. Higher balance makes an offense harder for opponents to shut down by keying on a single player.',
    formula: 'Normalized Shannon Entropy: −Σ(p_i · ln p_i) / ln(N)',
    benchmark: 'Under 65% = star-heavy · 75–85% = well-balanced · 85%+ = very deep',
    higherIsBetter: true,
  },
  {
    id: 'hhi',
    abbr: 'HHI',
    aliases: ['Concentration Index', 'Herfindahl', 'Concentration', 'Usage Concentration'],
    name: 'Concentration Index (HHI)',
    sports: ['general', 'football', 'mbb', 'wbb', 'wvb', 'wsoc'],
    category: 'Core & Cross-Sport',
    short: 'Measures how heavily minutes or touches are concentrated among the top players.',
    plainEnglish:
      'Sums the squared shares of team minutes or usage across the roster to quantify workload concentration. A lower index means deeper lineup balance, while a higher index means the team leans heavily on a core group.',
    formula: 'Σ(Player Share²), where 1/HHI approximates effective lineup size',
    benchmark: 'Lower = deeper distribution · Higher = tighter core reliance',
    higherIsBetter: 'context',
  },
  {
    id: 'gp',
    abbr: 'GP',
    aliases: ['Games Played', 'Matches Played', 'MP'],
    name: 'Games Played',
    sports: ['general', 'football', 'mbb', 'wbb', 'wvb', 'wsoc'],
    category: 'Core & Cross-Sport',
    short: 'Total number of games or matches in which a player appeared.',
    plainEnglish:
      'Counts every game in which an athlete logged playing time during the selected season or split. It provides sample-size context when evaluating per-game averages and shooting percentages.',
    benchmark: 'More games = more reliable sample size',
    higherIsBetter: 'context',
  },
  {
    id: 'gs',
    abbr: 'GS',
    aliases: ['Games Started', 'Starts', 'GP/GS'],
    name: 'Games Started',
    sports: ['general', 'football', 'mbb', 'wbb', 'wvb', 'wsoc'],
    category: 'Core & Cross-Sport',
    short: 'Total number of games in which a player was in the starting lineup.',
    plainEnglish:
      'Tracks how often an athlete opened the contest on the field or court. Comparing starts to games played distinguishes regular starters from key reserves.',
    benchmark: 'Shown alongside GP as GP/GS',
    higherIsBetter: 'context',
  },
  {
    id: 'streak',
    abbr: 'Streak',
    aliases: ['Current Streak', 'Win Streak', 'Form Streak'],
    name: 'Current Streak',
    sports: ['general', 'football', 'mbb', 'wbb', 'wvb', 'wsoc'],
    category: 'Core & Cross-Sport',
    short: 'Consecutive wins (W), losses (L), or draws (T) entering the next game.',
    plainEnglish:
      'Summarizes the team’s unbroken run of identical results in recent completed games. It gives a quick snapshot of short-term momentum heading into the upcoming matchup.',
    benchmark: 'W3+ = hot streak · L3+ = cold stretch',
    higherIsBetter: 'context',
  },

  // ===========================================================================
  // MEN'S FOOTBALL
  // ===========================================================================
  {
    id: 'epaPerPlay',
    abbr: 'EPA/Play',
    aliases: ['EPA', 'Est. EPA/Play', 'Off EPA', 'Def EPA', 'Off EPA/Play', 'Def EPA/Play'],
    name: 'Expected Points Added per Play',
    sports: ['football'],
    category: 'Offense & Drives',
    short: 'Estimates how many points each play adds or costs compared to an average play.',
    plainEnglish:
      'Measures play value by considering yards gained, turnovers, explosive plays, and scoring efficiency rather than raw yardage alone. A positive offensive EPA/Play means the offense consistently improves its chances to score.',
    formula: 'Estimated Expected Points Added / Total Plays',
    benchmark: '0.00 = average · +0.10 = strong offense · +0.20+ = elite FCS offense',
    higherIsBetter: true,
  },
  {
    id: 'netEpa',
    abbr: 'Net EPA',
    aliases: ['Net EPA/Play', 'Game Net EPA/Play', '3-Gm Rolling Net EPA'],
    name: 'Net EPA per Play',
    sports: ['football'],
    category: 'Offense & Drives',
    short: 'Offensive EPA per play minus Defensive EPA per play allowed.',
    plainEnglish:
      'Combines offensive efficiency and defensive stinginess into a single per-play margin. Teams with a positive Net EPA/Play consistently outplay opponents on a snap-by-snap basis.',
    formula: 'Offensive EPA/Play − Defensive EPA/Play Allowed',
    benchmark: '0.00 = even · +0.10 = solid advantage · +0.20+ = dominant team',
    higherIsBetter: true,
  },
  {
    id: 'ypp',
    abbr: 'YPP',
    aliases: ['Yards per Play', 'Yds/Play', 'Off YPP', 'Def YPP', 'Off / Def YPP', 'Net YPP', 'Game Net YPP'],
    name: 'Yards per Play',
    sports: ['football'],
    category: 'Offense & Drives',
    short: 'Average yards gained (or allowed) on every offensive snap, combining runs and passes.',
    plainEnglish:
      'Divides total yards by total plays to show how efficiently an offense moves the chains without being skewed by tempo. Net YPP subtracts opponent YPP from USD YPP to capture overall efficiency margin.',
    formula: 'Total Yards / Total Offensive Plays',
    benchmark: '5.5 YPP = solid · 6.2+ YPP = strong · Net YPP +1.0+ = clear edge',
    higherIsBetter: true,
  },
  {
    id: 'successRate',
    abbr: 'Success%',
    aliases: ['Success Rate', 'SR', 'Off Success Rate', 'Def Success Rate'],
    name: 'Success Rate',
    sports: ['football'],
    category: 'Offense & Drives',
    short: 'Percentage of plays that keep the offense on schedule for a first down or touchdown.',
    plainEnglish:
      'Measures play-to-play consistency by tracking how often an offense stays ahead of the chains (gaining 50% of needed yards on 1st down, 70% on 2nd, or converting 3rd/4th). Unlike big-play averages, it rewards steady drive-sustaining football.',
    formula: 'Successful Plays / Total Plays × 100',
    benchmark: '42% = average · 46%+ = very consistent · Under 38% = stalls often',
    higherIsBetter: true,
  },
  {
    id: 'explosiveness',
    abbr: 'Explosive',
    aliases: ['Explosiveness', 'Explosive Rate', 'Explosive Play Rate', 'Big Plays', 'IsoPPP'],
    name: 'Explosiveness',
    sports: ['football'],
    category: 'Offense & Drives',
    short: 'How big the gains are when plays succeed, highlighting chunk yardage and home-run strikes.',
    plainEnglish:
      'Captures an offense’s ability to break off chunk gains (typically 10+ yard runs or 20+ yard passes) rather than grinding 4 yards at a time. Pairing high explosiveness with steady success rate creates the toughest offenses to defend.',
    formula: 'Average gain or big-play share on successful plays',
    benchmark: '12%+ big-play rate = dangerous · 15%+ = elite big-play threat',
    higherIsBetter: true,
  },
  {
    id: 'havocRate',
    abbr: 'Havoc%',
    aliases: ['Havoc', 'Havoc Rate', 'Defensive Havoc', 'Defensive Havoc Rate', 'Def Havoc'],
    name: 'Defensive Havoc Rate',
    sports: ['football'],
    category: 'Defense & Havoc',
    short: 'Percentage of opponent plays disrupted by a TFL, sack, interception, pass breakup, or forced fumble.',
    plainEnglish:
      'Counts every negative or game-changing defensive play—tackles for loss, pass breakups, interceptions, and forced fumbles—divided by opponent plays faced. High havoc forces offenses behind the chains and creates turnovers.',
    formula: '(TFL + PBU + INT + Forced Fumbles) / Opponent Plays × 100',
    benchmark: '14–16% = FCS average · 18%+ = disruptive · 22%+ = elite defense',
    higherIsBetter: true,
  },
  {
    id: 'front7Havoc',
    abbr: 'Front-7 Havoc',
    aliases: ['Front 7 Havoc', 'Front-7 Havoc Rate', 'Line Havoc'],
    name: 'Front-7 Havoc Rate',
    sports: ['football'],
    category: 'Defense & Havoc',
    short: 'Share of opponent snaps disrupted at or behind the line of scrimmage by tackles for loss and forced fumbles.',
    plainEnglish:
      'Isolates havoc created up front by defensive linemen and linebackers through tackles for loss, sacks, and strip plays. It shows whether the defense is winning the battle at the line of scrimmage.',
    formula: '(TFL + Forced Fumbles) / Opponent Plays × 100',
    benchmark: '8–10% = average · 12%+ = strong pass rush & run disruption',
    higherIsBetter: true,
  },
  {
    id: 'secondaryHavoc',
    abbr: 'Sec. Havoc',
    aliases: ['Secondary Havoc', 'Secondary Havoc Rate', 'DB Havoc', 'Coverage Havoc'],
    name: 'Secondary Havoc Rate',
    sports: ['football'],
    category: 'Defense & Havoc',
    short: 'Share of opponent plays disrupted in coverage through interceptions and pass breakups.',
    plainEnglish:
      'Measures how actively defensive backs and coverage defenders contest throws via interceptions and broken-up passes. High secondary havoc shrinks throwing windows and punishes risky passing.',
    formula: '(Interceptions + Pass Breakups) / Opponent Plays × 100',
    benchmark: '5–6% = average · 8%+ = ball-hawking secondary',
    higherIsBetter: true,
  },
  {
    id: 'redZoneTdPct',
    abbr: 'RZ TD%',
    aliases: ['Red Zone', 'Red Zone TD%', 'Red Zone %', 'Red Zone Scoring', 'RZ%'],
    name: 'Red Zone Touchdown %',
    sports: ['football'],
    category: 'Offense & Drives',
    short: 'Percentage of trips inside the opponent’s 20-yard line that end in touchdowns rather than field goals.',
    plainEnglish:
      'Tracks how often an offense finishes drives with six points once it reaches the 20-yard line. Settling for field goals instead of touchdowns is one of the fastest ways to leave points on the board.',
    formula: 'Red Zone Touchdowns / Red Zone Trips × 100',
    benchmark: '55–60% = average · 68%+ = strong finisher · Under 50% = stalls inside the 20',
    higherIsBetter: true,
  },
  {
    id: 'finishingDrives',
    abbr: 'Pts/Opp',
    aliases: ['Finishing Drives', 'Points per Scoring Opportunity', 'Pts/Trip', 'Points per Opportunity'],
    name: 'Points per Scoring Opportunity',
    sports: ['football'],
    category: 'Offense & Drives',
    short: 'Average points scored whenever a drive crosses the opponent’s 40-yard line.',
    plainEnglish:
      'Measures how well a team turns promising field position into actual scoreboard points. It captures red-zone execution, kicking reliability, and avoiding costly turnovers in scoring range.',
    formula: 'Total Points Scored / Drives Reaching Opponent 40-Yard Line',
    benchmark: '3.5–4.0 = average · 4.5+ = efficient finisher · 5.0+ = elite',
    higherIsBetter: true,
  },
  {
    id: 'thirdDownPct',
    abbr: '3rd Down%',
    aliases: ['3rd Down', 'Third Down %', '3D%', '3rd Down Conv%'],
    name: '3rd Down Conversion %',
    sports: ['football'],
    category: 'Offense & Drives',
    short: 'Percentage of 3rd-down plays that result in a first down or touchdown.',
    plainEnglish:
      'Shows how reliably an offense extends drives on money downs—or how well a defense gets off the field. Sustained 3rd-down success controls possession and wears down opposing defenses.',
    formula: '3rd-Down Conversions / 3rd-Down Attempts × 100',
    benchmark: '38–40% = average · 45%+ = strong offense · Under 33% allowed = strong defense',
    higherIsBetter: true,
  },
  {
    id: 'fourthDownPct',
    abbr: '4th Down%',
    aliases: ['4th Down', 'Fourth Down %', '4D%', '4th Down Conv%'],
    name: '4th Down Conversion %',
    sports: ['football'],
    category: 'Offense & Drives',
    short: 'Percentage of 4th-down go-for-it attempts that pick up a first down or score.',
    plainEnglish:
      'Tracks execution in high-leverage short-yardage and trailing situations when a team keeps its offense on the field. Converting 4th downs extends scoring drives and swings win probability dramatically.',
    formula: '4th-Down Conversions / 4th-Down Attempts × 100',
    benchmark: '50% = baseline · 60%+ = strong short-yardage execution',
    higherIsBetter: true,
  },
  {
    id: 'turnoverMargin',
    abbr: 'TO Margin',
    aliases: ['Turnover Margin', 'TO Diff', 'Turnover Diff', 'Takeaways'],
    name: 'Turnover Margin',
    sports: ['football'],
    category: 'Offense & Drives',
    short: 'Takeaways gained by the defense minus interceptions and fumbles lost by the offense.',
    plainEnglish:
      'Captures the net balance of extra possessions earned versus given away through interceptions and lost fumbles. Winning the turnover battle is one of the strongest predictors of winning football games.',
    formula: '(Opponent INT + Opponent Fumbles Lost) − (Own INT + Own Fumbles Lost)',
    benchmark: '0 = even · +0.5/game or +5 season = strong edge',
    higherIsBetter: true,
  },
  {
    id: 'top',
    abbr: 'TOP',
    aliases: ['Time of Possession', 'Possession Time', 'Time of Poss'],
    name: 'Time of Possession',
    sports: ['football'],
    category: 'Offense & Drives',
    short: 'How long a team holds the football on offense during a 60-minute game.',
    plainEnglish:
      'Measures clock control in minutes and seconds per game. Winning possession keeps the defense fresh and limits the opponent’s scoring chances, though fast-strike offenses can win with lower TOP.',
    formula: 'Total Offensive Clock Time / Games',
    benchmark: '30:00 = even split · 32:00+ = strong ball control',
    higherIsBetter: 'context',
  },
  {
    id: 'anya',
    abbr: 'ANY/A',
    aliases: ['Adjusted Net Yards per Attempt', 'Adj Net Yds/Att'],
    name: 'Adjusted Net Yards per Attempt',
    sports: ['football'],
    category: 'Passing, Rushing & Receiving',
    short: 'A comprehensive passing efficiency metric rewarding touchdowns while penalizing interceptions and sacks.',
    plainEnglish:
      'Improves on plain yards per attempt by adding a 20-yard bonus per touchdown, subtracting 45 yards per interception, and deducting sack yards lost. It is one of the best single-number summaries of quarterback play.',
    formula: '(Pass Yds + 20×TD − 45×INT − Sack Yds) / (Pass Att + Sacks)',
    benchmark: '6.0 = solid FCS starter · 7.0+ = strong · 8.0+ = all-conference',
    higherIsBetter: true,
  },
  {
    id: 'passEfficiency',
    abbr: 'Pass Eff',
    aliases: ['NCAA Passing Efficiency', 'Passing Efficiency', 'Passer Rating', 'Pass Eff Rating'],
    name: 'NCAA Passing Efficiency',
    sports: ['football'],
    category: 'Passing, Rushing & Receiving',
    short: 'The official NCAA quarterback rating combining completion rate, yards per attempt, touchdowns, and interceptions.',
    plainEnglish:
      'Combines the four core pillars of passing accuracy, depth, scoring, and ball security into one NCAA-standard index. Higher ratings indicate quarterbacks who move the ball efficiently without giving it away.',
    formula: '((8.4×Yds) + (330×TD) + (100×Comp) − (200×INT)) / Att',
    benchmark: '125–135 = average FCS · 145+ = strong · 160+ = elite',
    higherIsBetter: true,
  },
  {
    id: 'ypa',
    abbr: 'YPA',
    aliases: ['Yards per Attempt', 'Yds/Att', 'Pass YPA'],
    name: 'Yards per Pass Attempt',
    sports: ['football'],
    category: 'Passing, Rushing & Receiving',
    short: 'Average passing yards gained per throw, including incompletions.',
    plainEnglish:
      'Measures how effectively a quarterback pushes the ball downfield on every pass attempt. Unlike completion percentage alone, it rewards vertical throws rather than short checkdowns.',
    formula: 'Passing Yards / Pass Attempts',
    benchmark: '7.0 = average · 8.0+ = strong · 9.0+ = explosive passing attack',
    higherIsBetter: true,
  },
  {
    id: 'compPct',
    abbr: 'Comp%',
    aliases: ['Completion %', 'Completion Percentage', 'CMP%', 'Comp/Att'],
    name: 'Completion Percentage',
    sports: ['football'],
    category: 'Passing, Rushing & Receiving',
    short: 'Percentage of thrown passes caught by a receiver.',
    plainEnglish:
      'Shows basic passing accuracy and timing between the quarterback and receivers. It is best read alongside yards per attempt to see whether completions are coming downfield or near the line.',
    formula: 'Completions / Pass Attempts × 100',
    benchmark: '60% = solid · 65%+ = sharp accuracy',
    higherIsBetter: true,
  },
  {
    id: 'ypc',
    abbr: 'YPC',
    aliases: ['Yards per Carry', 'Yds/Carry', 'Yds/Rush', 'Rush Avg'],
    name: 'Yards per Carry',
    sports: ['football'],
    category: 'Passing, Rushing & Receiving',
    short: 'Average rushing yards gained on each running attempt.',
    plainEnglish:
      'Measures how productively a ball carrier or offensive line creates yardage on the ground. Consistently clearing 4.5+ yards per carry keeps an offense in manageable 2nd- and 3rd-down situations.',
    formula: 'Rushing Yards / Rushing Attempts',
    benchmark: '4.0 = average · 4.8+ = strong · 5.5+ = explosive runner',
    higherIsBetter: true,
  },
  {
    id: 'ypr',
    abbr: 'YPR',
    aliases: ['Yards per Reception', 'Yds/Rec', 'Yds/Catch', 'Rec Avg'],
    name: 'Yards per Reception',
    sports: ['football'],
    category: 'Passing, Rushing & Receiving',
    short: 'Average yards gained each time a receiver catches a pass.',
    plainEnglish:
      'Distinguishes possession receivers who work underneath from vertical threats who stretch the field and run after the catch. High YPR signals a player who creates chunk plays whenever targeted.',
    formula: 'Receiving Yards / Receptions',
    benchmark: '10–12 = possession target · 14–16 = strong · 17+ = deep threat',
    higherIsBetter: true,
  },
  {
    id: 'carryShare',
    abbr: 'Share%',
    aliases: ['Carry Share', 'Yd Share', 'Yard Share', 'Rush Share', 'Rec Yard Share'],
    name: 'Workload / Yardage Share',
    sports: ['football'],
    category: 'Passing, Rushing & Receiving',
    short: 'Percentage of the team’s total carries or receiving yards belonging to one player.',
    plainEnglish:
      'Shows how central a running back or receiver is to the offensive game plan. High share players are the focal points opposing defenses must account for on every drive.',
    formula: 'Player Carries (or Receiving Yards) / Team Total × 100',
    benchmark: '25%+ = primary contributor · 40%+ = feature back or #1 receiver',
    higherIsBetter: 'context',
  },
  {
    id: 'tackles',
    abbr: 'Tkl',
    aliases: ['Tackles', 'Total Tackles', 'Solo/Ast'],
    name: 'Total Tackles',
    sports: ['football'],
    category: 'Defense & Havoc',
    short: 'Combined solo tackles and assisted tackles recorded by a defender.',
    plainEnglish:
      'Counts every play where a defender brings down or helps bring down the ball carrier. Linebackers and safeties usually lead the team because they range across the middle of the field.',
    formula: 'Solo Tackles + Assisted Tackles',
    benchmark: '5+ per game = active defender · 8+ per game = team leader',
    higherIsBetter: true,
  },
  {
    id: 'tfl',
    abbr: 'TFL',
    aliases: ['Tackles for Loss', 'Tackles For Loss'],
    name: 'Tackles for Loss',
    sports: ['football'],
    category: 'Defense & Havoc',
    short: 'Tackles made behind the line of scrimmage that push the offense backward.',
    plainEnglish:
      'Counts stops on runs or passes—including sacks—that lose yardage for the offense. Tackles for loss are drive killers that put offenses into tough 2nd- and 3rd-and-long spots.',
    formula: 'Solo TFL + 0.5 × Assisted TFL',
    benchmark: '1.0+ per game or 10+ per season = disruptive front-seven player',
    higherIsBetter: true,
  },
  {
    id: 'sacks',
    abbr: 'Sacks',
    aliases: ['SCK', 'QB Sacks', 'Quarterback Sacks'],
    name: 'Quarterback Sacks',
    sports: ['football'],
    category: 'Defense & Havoc',
    short: 'Tackling the opposing quarterback behind the line of scrimmage before a pass is thrown.',
    plainEnglish:
      'Records every pass play blown up in the backfield for a loss of yards. Sacks stall drives, push opponents out of field-goal range, and frequently create fumbles.',
    formula: 'Solo Sacks + 0.5 × Shared Sacks',
    benchmark: '5+ per season = strong pass rusher · 8+ = all-conference edge',
    higherIsBetter: true,
  },
  {
    id: 'qbh',
    abbr: 'QBH',
    aliases: ['Quarterback Hurries', 'QB Hurries', 'Hurries'],
    name: 'Quarterback Hurries',
    sports: ['football'],
    category: 'Defense & Havoc',
    short: 'Plays where a defender forces the quarterback to throw early or scramble without getting a sack.',
    plainEnglish:
      'Captures pass-rush pressure that disrupts timing even when the quarterback avoids going down. Consistent hurries lower opponent accuracy and lead to interceptions.',
    benchmark: '5+ per season = steady pass-rush pressure',
    higherIsBetter: true,
  },
  {
    id: 'defInt',
    abbr: 'INT',
    aliases: ['Interceptions', 'TD / INT', 'Picks'],
    name: 'Interceptions',
    sports: ['football'],
    category: 'Defense & Havoc',
    short: 'Passes caught by the defense, immediately ending the opponent’s drive.',
    plainEnglish:
      'Tracks turnovers created through the air—for defenders it measures playmaking in coverage, while for quarterbacks it tracks costly giveaways. A single interception can swing an entire game’s field position and momentum.',
    benchmark: 'Defense: 3+ per season = ball hawk · QB: fewer than 1 per 40 attempts = strong',
    higherIsBetter: 'context',
  },
  {
    id: 'pbu',
    abbr: 'PBU',
    aliases: ['Passes Broken Up', 'Pass Breakups', 'Passes Defended'],
    name: 'Passes Broken Up',
    sports: ['football'],
    category: 'Defense & Havoc',
    short: 'Times a defender bats away or disrupts a pass to force an incompletion.',
    plainEnglish:
      'Measures tight pass coverage by crediting defenders who knock the ball loose before a receiver can secure it. High PBU totals signal a reliable cover corner or safety.',
    benchmark: '5+ per season = strong coverage defender · 10+ = shutdown corner',
    higherIsBetter: true,
  },
  {
    id: 'ff',
    abbr: 'FF',
    aliases: ['Forced Fumbles'],
    name: 'Forced Fumbles',
    sports: ['football'],
    category: 'Defense & Havoc',
    short: 'Plays where a defender knocks the football loose from a ball carrier.',
    plainEnglish:
      'Credits the specific defender who punches or jars the ball free during a tackle. Unlike fumble recoveries, forcing fumbles is a repeatable physical skill that creates sudden turnovers.',
    benchmark: '2+ per season = high-impact playmaker',
    higherIsBetter: true,
  },
  {
    id: 'fr',
    abbr: 'FR',
    aliases: ['Fumble Recoveries'],
    name: 'Fumble Recoveries',
    sports: ['football'],
    category: 'Defense & Havoc',
    short: 'Loose fumbles secured by a defender to give possession back to their team.',
    plainEnglish:
      'Tracks players who jump on a loose ball to complete a turnover. Recovering fumbles immediately flips possession and often hands the offense a short field.',
    benchmark: '2+ per season = opportunistic defender',
    higherIsBetter: true,
  },
  {
    id: 'fgKickPct',
    abbr: 'FG%',
    aliases: ['FG M/A', 'XP M/A', 'Field Goal %', 'Kicking FG%'],
    name: 'Field Goal Percentage (Kicking)',
    sports: ['football'],
    category: 'Special Teams',
    short: 'Percentage of field-goal kicks converted through the uprights.',
    plainEnglish:
      'Measures kicking accuracy when a drive stalls in opponent territory. Reliable placekicking turns stalled drives into guaranteed three-point rewards and wins close games.',
    formula: 'Field Goals Made / Field Goals Attempted × 100',
    benchmark: '75% = solid college kicker · 82%+ = very reliable',
    higherIsBetter: true,
  },
  {
    id: 'puntAvg',
    abbr: 'Punt Avg',
    aliases: ['Punts', 'Punting Average', 'Yds/Punt'],
    name: 'Punting Average',
    sports: ['football'],
    category: 'Special Teams',
    short: 'Average distance in yards of a punter’s kicks from the line of scrimmage.',
    plainEnglish:
      'Measures how effectively a punter flips field position when the offense is forced to kick. Strong punting forces opponents to drive 80+ yards to score.',
    formula: 'Total Punt Yards / Total Punts',
    benchmark: '40 yds = solid FCS average · 43+ yds = strong field-position advantage',
    higherIsBetter: true,
  },
  {
    id: 'in20',
    abbr: 'In-20',
    aliases: ['In20', 'Punts Inside 20', 'Punts Inside the 20', 'Inside 20'],
    name: 'Punts Inside the 20',
    sports: ['football'],
    category: 'Special Teams',
    short: 'Number of punts downed or fair-caught inside the opponent’s 20-yard line.',
    plainEnglish:
      'Measures directional control and hang time by tracking how often a punter pins the opponent deep in their own end. Pinning a team inside its 20 dramatically reduces the chance of a scoring drive.',
    benchmark: '35%+ of punts inside the 20 = strong directional punter',
    higherIsBetter: true,
  },
  {
    id: 'returnYards',
    abbr: 'KR / PR Yds',
    aliases: ['Return Yards', 'Return Yds', 'KR Yds', 'PR Yds'],
    name: 'Kick & Punt Return Yards',
    sports: ['football'],
    category: 'Special Teams',
    short: 'Total yards gained returning opposing kickoffs (KR) and punts (PR).',
    plainEnglish:
      'Tracks hidden yardage created by special teams returners before the offense even takes the field. Big returns shorten the field and give the offense immediate scoring momentum.',
    benchmark: '22+ yds/KR or 10+ yds/PR = strong return production',
    higherIsBetter: true,
  },

  // ===========================================================================
  // MEN'S & WOMEN'S BASKETBALL
  // ===========================================================================
  {
    id: 'ortg',
    abbr: 'ORtg',
    aliases: ['Offensive Rating', 'Off Rtg', 'Off Rating', 'USD ORtg', 'USD ORtg (Game)', 'Rolling 5-Gm ORtg'],
    name: 'Offensive Rating',
    sports: ['mbb', 'wbb'],
    category: 'Efficiency & Tempo',
    short: 'Points scored per 100 possessions—measuring offensive efficiency independent of game speed.',
    plainEnglish:
      'Adjusts scoring for pace so fast-paced and slow-paced teams can be compared fairly. It tells you how well a team converts each trip down the floor into points.',
    formula: '(Points Scored / Estimated Possessions) × 100',
    benchmark: 'MBB: 105 avg · 112+ strong | WBB: 94 avg · 103+ strong',
    higherIsBetter: true,
  },
  {
    id: 'drtg',
    abbr: 'DRtg',
    aliases: ['Defensive Rating', 'Def Rtg', 'Def Rating', 'Opp DRtg', 'Opp DRtg (Game)', 'Rolling 5-Gm DRtg'],
    name: 'Defensive Rating',
    sports: ['mbb', 'wbb'],
    category: 'Efficiency & Tempo',
    short: 'Points allowed per 100 opponent possessions—lower numbers mean a tougher defense.',
    plainEnglish:
      'Measures how efficiently a team gets stops regardless of how fast the opponent plays. Holding opponents below 100 points per 100 possessions means allowing less than one point per trip.',
    formula: '(Opponent Points / Estimated Possessions) × 100',
    benchmark: 'Lower is better · MBB: <100 strong | WBB: <88 strong',
    higherIsBetter: false,
  },
  {
    id: 'netRtg',
    abbr: 'Net Rtg',
    aliases: ['Net Rating', 'Net Efficiency', 'Net Efficiency (per 100)', 'Net Eff'],
    name: 'Net Rating',
    sports: ['mbb', 'wbb'],
    category: 'Efficiency & Tempo',
    short: 'Offensive Rating minus Defensive Rating—point margin per 100 possessions.',
    plainEnglish:
      'Summarizes overall team strength in one pace-neutral number by comparing points scored and allowed per 100 trips. A positive Net Rating means the Coyotes outscore opponents on a per-possession basis.',
    formula: 'Offensive Rating − Defensive Rating',
    benchmark: '0.0 = even · +5.0 = solid winner · +10.0+ = conference title contender',
    higherIsBetter: true,
  },
  {
    id: 'pace',
    abbr: 'Pace',
    aliases: ['Tempo', 'Poss/40', 'Possessions', 'Possessions/Game'],
    name: 'Tempo / Pace',
    sports: ['mbb', 'wbb'],
    category: 'Efficiency & Tempo',
    short: 'Estimated number of possessions a team plays per 40-minute game.',
    plainEnglish:
      'Shows whether a team prefers a fast, up-and-down transition style or a deliberate half-court game. Pace itself is neither good nor bad—it simply describes how quickly a team plays.',
    formula: 'Estimated Possessions per 40 Minutes',
    benchmark: 'Under 66 = slow/deliberate · 68–70 = average · 73+ = fast tempo',
    higherIsBetter: 'context',
  },
  {
    id: 'fourFactors',
    abbr: '4 Factors',
    aliases: ['Four Factors', 'Dean Oliver Four Factors'],
    name: 'Four Factors of Basketball',
    sports: ['mbb', 'wbb'],
    category: 'Efficiency & Tempo',
    short: 'The four stats that explain almost every basketball game: shooting (eFG%), turnovers, offensive rebounds, and free throws.',
    plainEnglish:
      'Developed by basketball analyst Dean Oliver, the Four Factors break winning down into shooting accuracy (40% weight), ball security (25%), second chances (20%), and getting to the line (15%). Winning at least three of the four factors wins the vast majority of games.',
    formula: 'eFG% (40%) + TOV% (25%) + ORB% (20%) + FTr (15%)',
    benchmark: 'Win 3 of 4 factors = ~85%+ win rate',
    higherIsBetter: 'context',
  },
  {
    id: 'efgPct',
    abbr: 'eFG%',
    aliases: ['Effective FG%', 'Effective Field Goal %', 'eFG% (40%)'],
    name: 'Effective Field Goal %',
    sports: ['mbb', 'wbb'],
    category: 'Shooting & Scoring',
    short: 'Field goal percentage adjusted to give 3-pointers their extra 50% scoring value.',
    plainEnglish:
      'Because a 3-pointer is worth 1.5 times as much as a 2-pointer, regular FG% undervalues good outside shooters. Effective FG% puts 2-point and 3-point shooting on the same scoring scale.',
    formula: '(FGM + 0.5 × 3PM) / FGA × 100',
    benchmark: 'MBB: 50% avg · 54%+ strong | WBB: 46% avg · 51%+ strong',
    higherIsBetter: true,
  },
  {
    id: 'tovPct',
    abbr: 'TOV%',
    aliases: ['Turnover Rate', 'TOV% (25%)', 'TO%', 'Turnover %', 'TOV/G', 'TOV/40'],
    name: 'Turnover Rate',
    sports: ['mbb', 'wbb'],
    category: 'Playmaking & Ball Security',
    short: 'Percentage of possessions that end in a turnover instead of a shot or free throws—lower is better.',
    plainEnglish:
      'Measures ball security by showing how often a team or player gives the ball away before getting a shot off. Keeping turnovers low maximizes shot attempts and prevents easy opponent fast breaks.',
    formula: 'Turnovers / (FGA + 0.44×FTA + TOV) × 100',
    benchmark: 'Lower is better · Under 15% = sharp ball security · Over 20% = turnover-prone',
    higherIsBetter: false,
  },
  {
    id: 'orbPct',
    abbr: 'ORB%',
    aliases: ['Offensive Rebound %', 'ORB% (20%)', 'OReb%', 'ORB/40'],
    name: 'Offensive Rebound %',
    sports: ['mbb', 'wbb'],
    category: 'Rebounding & Rotation',
    short: 'Percentage of missed shots by a team that it rebounds itself for a second-chance possession.',
    plainEnglish:
      'Tracks how often a team extends possessions by grabbing its own misses instead of letting the defense clear the glass. Extra possessions from offensive rebounds often turn average shooting nights into wins.',
    formula: 'Team ORB / (Team ORB + Opponent DRB) × 100',
    benchmark: '28% = D-I average · 33%+ = strong offensive rebounding team',
    higherIsBetter: true,
  },
  {
    id: 'ftr',
    abbr: 'FTr',
    aliases: ['Free Throw Rate', 'FTr (15%)', 'FT Rate', 'FTA/FGA'],
    name: 'Free Throw Rate',
    sports: ['mbb', 'wbb'],
    category: 'Shooting & Scoring',
    short: 'How often a team or player gets to the free-throw line relative to field-goal attempts.',
    plainEnglish:
      'Divides free-throw attempts by field-goal attempts to show aggressiveness attacking the basket and drawing fouls. Getting to the line creates high-efficiency points and puts opponents in foul trouble.',
    formula: 'Free Throw Attempts / Field Goal Attempts',
    benchmark: '0.30 = average · 0.38+ = physical, downhill attack',
    higherIsBetter: true,
  },
  {
    id: 'tsPct',
    abbr: 'TS%',
    aliases: ['True Shooting %', 'True Shooting'],
    name: 'True Shooting %',
    sports: ['mbb', 'wbb'],
    category: 'Shooting & Scoring',
    short: 'Overall scoring efficiency combining 2-pointers, 3-pointers, and free throws in one number.',
    plainEnglish:
      'Measures how many points a player produces per shooting possession across every way to score. It is the gold-standard efficiency stat because it rewards rim finishers, 3-point shooters, and foul drawers equally.',
    formula: 'Points / (2 × (FGA + 0.44 × FTA)) × 100',
    benchmark: 'MBB: 54% avg · 60%+ elite | WBB: 51% avg · 58%+ elite',
    higherIsBetter: true,
  },
  {
    id: 'fgPct',
    abbr: 'FG%',
    aliases: ['Field Goal %', 'Field Goal Percentage'],
    name: 'Field Goal Percentage',
    sports: ['mbb', 'wbb'],
    category: 'Shooting & Scoring',
    short: 'Percentage of all 2-point and 3-point field-goal attempts that go in.',
    plainEnglish:
      'Shows raw shooting accuracy from the floor without adjusting for 3-point value or free throws. Post players usually post higher FG% because they shoot closer to the rim, while perimeter shooters rely more on eFG% and TS%.',
    formula: 'Field Goals Made / Field Goals Attempted × 100',
    benchmark: '44% = solid overall · 50%+ = very efficient',
    higherIsBetter: true,
  },
  {
    id: 'threePct',
    abbr: '3P%',
    aliases: ['3-Point %', '3PT%', 'Three Point %'],
    name: '3-Point Percentage',
    sports: ['mbb', 'wbb'],
    category: 'Shooting & Scoring',
    short: 'Percentage of shots made from behind the 3-point arc.',
    plainEnglish:
      'Measures perimeter shooting accuracy from long range. Because 3-pointers are worth 50% more than 2-pointers, hitting 35% from deep produces the same points per shot as shooting 52.5% on 2-pointers.',
    formula: '3-Pointers Made / 3-Pointers Attempted × 100',
    benchmark: '33% = D-I average · 37%+ = strong · 40%+ = elite shooter',
    higherIsBetter: true,
  },
  {
    id: 'ftPct',
    abbr: 'FT%',
    aliases: ['Free Throw %', 'Free Throw Percentage'],
    name: 'Free Throw Percentage',
    sports: ['mbb', 'wbb'],
    category: 'Shooting & Scoring',
    short: 'Percentage of uncontested foul shots made from the free-throw line.',
    plainEnglish:
      'Shows reliability at the charity stripe, which is especially critical in the final two minutes of close games. Teams shooting over 75% at the line protect late leads far more effectively.',
    formula: 'Free Throws Made / Free Throws Attempted × 100',
    benchmark: '71% = D-I average · 78%+ = reliable · 85%+ = automatic',
    higherIsBetter: true,
  },
  {
    id: 'usgPct',
    abbr: 'USG%',
    aliases: ['Usage Rate', 'Usage', 'Usage %'],
    name: 'Usage Rate',
    sports: ['mbb', 'wbb'],
    category: 'Shooting & Scoring',
    short: 'Percentage of team possessions ended by a player via a shot, free throws, or turnover while on the floor.',
    plainEnglish:
      'Shows how much of the offensive workload runs through a specific player while they are in the game. A team’s five players on the court average 20% usage each, so higher numbers identify primary scorers.',
    formula: 'Player (FGA + 0.44×FTA + TOV) share of team possessions while on court',
    benchmark: '20% = average share · 25%+ = primary option · 30%+ = high-volume focal point',
    higherIsBetter: 'context',
  },
  {
    id: 'astToTov',
    abbr: 'AST/TOV',
    aliases: ['AST/TO', 'A/TO', 'Assist-to-Turnover', 'Assist-to-Turnover Ratio'],
    name: 'Assist-to-Turnover Ratio',
    sports: ['mbb', 'wbb'],
    category: 'Playmaking & Ball Security',
    short: 'How many assists a player or team records for every turnover committed.',
    plainEnglish:
      'Balances passing creation against ball security in a single easy-to-read ratio. Ratios above 2.0 indicate disciplined guards who create good looks for teammates without giving away possessions.',
    formula: 'Assists / Turnovers',
    benchmark: '1.0 = even · 1.5+ = solid · 2.0+ = high-level point guard play',
    higherIsBetter: true,
  },
  {
    id: 'astPct',
    abbr: 'AST%',
    aliases: ['Assist Rate', 'Assist %', 'APG', 'AST/40', 'Ast/40', 'Playmaking Pillar'],
    name: 'Assist Rate',
    sports: ['mbb', 'wbb'],
    category: 'Playmaking & Ball Security',
    short: 'Percentage of teammate field goals a player assists while on the floor.',
    plainEnglish:
      'Measures playmaking share by estimating what fraction of made baskets by teammates were directly set up by this player. It adjusts for playing time and team pace better than raw assists per game.',
    formula: 'Estimated share of teammate FGM assisted while player is on court',
    benchmark: '15% = secondary creator · 25%+ = primary playmaker',
    higherIsBetter: true,
  },
  {
    id: 'trbPct',
    abbr: 'TRB%',
    aliases: ['Total Rebound %', 'Reb%', 'RPG', 'Reb/40', 'DRB/40', 'Glass Pillar'],
    name: 'Total Rebound %',
    sports: ['mbb', 'wbb'],
    category: 'Rebounding & Rotation',
    short: 'Estimated percentage of all available rebounds a player grabs while on the court.',
    plainEnglish:
      'Measures rebounding impact regardless of game pace or how many shots are missed. Controlling the glass limits opponent second chances and launches transition offense.',
    formula: 'Player Rebounds / Estimated Available Rebounds While On Court × 100',
    benchmark: '8% = strong guard · 14%+ = strong forward · 18%+ = dominant rebounder',
    higherIsBetter: true,
  },
  {
    id: 'ptsPer40',
    abbr: 'Pts/40',
    aliases: ['Points per 40', 'P/40', 'Per-40', 'Scoring Pillar'],
    name: 'Points per 40 Minutes',
    sports: ['mbb', 'wbb'],
    category: 'Shooting & Scoring',
    short: 'How many points a player would score over a full 40-minute game at their current rate.',
    plainEnglish:
      'Scales a player’s scoring output to a full game’s worth of minutes so bench players and starters can be compared fairly. It spotlights efficient reserves who score quickly in limited minutes.',
    formula: '(Points / Minutes Played) × 40',
    benchmark: '14–16 = solid rotation scorer · 20+ = high-rate scorer',
    higherIsBetter: true,
  },
  {
    id: 'ppg',
    abbr: 'PPG',
    aliases: ['Points per Game', 'PPG Diff', 'Scoring Margin', 'Point Differential'],
    name: 'Points per Game',
    sports: ['mbb', 'wbb', 'football'],
    category: 'Shooting & Scoring',
    short: 'Average points scored per game by a player or team.',
    plainEnglish:
      'The most familiar measure of scoring volume across a season. Pairing PPG with efficiency stats like TS% (basketball) or YPP (football) shows both how much a player or team scores and how efficiently they do it.',
    formula: 'Total Points / Games Played',
    benchmark: 'Basketball player: 10+ = double-figure scorer · 16+ = team leader',
    higherIsBetter: true,
  },
  {
    id: 'mpg',
    abbr: 'MPG',
    aliases: ['Minutes per Game', 'Min/Gm'],
    name: 'Minutes per Game',
    sports: ['mbb', 'wbb'],
    category: 'Rebounding & Rotation',
    short: 'Average minutes played per game out of 40 regulation minutes.',
    plainEnglish:
      'Indicates a player’s role and workload within the coaching rotation. Core starters typically log 28 to 35 minutes per game, while bench contributors usually fall between 10 and 20.',
    formula: 'Total Minutes / Games Played',
    benchmark: '28+ = core starter · 15–24 = key rotation · <12 = reserve',
    higherIsBetter: 'context',
  },
  {
    id: 'stocks',
    abbr: 'Stocks',
    aliases: ['Stocks/G', 'Stocks/40', 'STL+BLK', 'Steals + Blocks', 'STL/G', 'STL/40', 'BLK/G', 'BLK/40'],
    name: 'Steals + Blocks (Stocks)',
    sports: ['mbb', 'wbb'],
    category: 'Defense & Havoc',
    short: 'Combined steals and blocked shots—a quick measure of active defensive playmaking.',
    plainEnglish:
      'Blends perimeter ball-hawking (steals) and rim protection (blocks) into one stat so guards and bigs are credited equally for disruptive defense. High stock rates reflect defenders who end opponent possessions early.',
    formula: 'Steals + Blocks (shown per game or per 40 minutes)',
    benchmark: '1.5+/game = active defender · 2.5+/game or 3.5+/40 = standout disruptor',
    higherIsBetter: true,
  },
  {
    id: 'gameScore',
    abbr: 'GmSc',
    aliases: ['Game Score', 'Hollinger Game Score', 'GmSc/40', 'Team Game Score'],
    name: 'Game Score',
    sports: ['mbb', 'wbb'],
    category: 'Core & Cross-Sport',
    short: 'A single-number box-score summary combining scoring, shooting, rebounds, assists, defense, and mistakes.',
    plainEnglish:
      'Created by John Hollinger, Game Score rewards points, rebounds, assists, steals, and blocks while penalizing missed shots, turnovers, and fouls. Roughly speaking, a Game Score of 10 is an average starter night and 20+ is a standout performance.',
    formula: 'PTS + 0.4×FGM − 0.7×FGA − 0.4×(FTA−FTM) + 0.7×ORB + 0.3×DRB + STL + 0.7×AST + 0.7×BLK − 0.4×PF − TOV',
    benchmark: '8–10 = solid game · 15+ = strong night · 22+ = dominant outing',
    higherIsBetter: true,
  },
  {
    id: 'winShareProxy',
    abbr: 'WS Proxy',
    aliases: ['Win Share Estimate', 'Win Share Proxy', 'Win Shares', 'WS'],
    name: 'Win Share Estimate',
    sports: ['mbb', 'wbb'],
    category: 'Core & Cross-Sport',
    short: 'Estimates how many team wins a player’s total season production is worth.',
    plainEnglish:
      'Translates cumulative offensive and defensive box-score contributions across the season into an approximate number of wins added. Players who log heavy, efficient minutes rise to the top.',
    formula: 'Cumulative Game Score & team efficiency share scaled to team wins',
    benchmark: '2.0+ = key starter · 4.0+ = all-conference season impact',
    higherIsBetter: true,
  },
  {
    id: 'threePointRate',
    abbr: '3PA Rate',
    aliases: ['3-Point Attempt Rate', '3PAr', '3P Rate', '3PT Rate'],
    name: '3-Point Attempt Rate',
    sports: ['mbb', 'wbb'],
    category: 'Shooting & Scoring',
    short: 'Percentage of all field-goal attempts taken from behind the 3-point line.',
    plainEnglish:
      'Describes shot selection by showing how heavily a player or team relies on perimeter shooting versus attacking the paint. High 3-point rates stretch opposing defenses and open driving lanes.',
    formula: '3-Point Attempts / Total Field Goal Attempts × 100',
    benchmark: 'Under 30% = paint-focused · 35–40% = balanced · 45%+ = perimeter-heavy',
    higherIsBetter: 'context',
  },
  {
    id: 'pointsPerShot',
    abbr: 'Pts/Shot',
    aliases: ['Points per Shot', 'PPS', 'Pts/FGA'],
    name: 'Points per Shot',
    sports: ['mbb', 'wbb'],
    category: 'Shooting & Scoring',
    short: 'Average points produced per field-goal attempt, including free throws.',
    plainEnglish:
      'Divides total points scored by field-goal attempts to show how much scoring punch a player gets out of every shot opportunity. Players who hit 3s and draw fouls routinely clear 1.30 points per shot.',
    formula: 'Total Points / Field Goal Attempts',
    benchmark: '1.10 = average · 1.25+ = efficient · 1.40+ = elite scorer',
    higherIsBetter: true,
  },
  {
    id: 'assistToFgm',
    abbr: 'AST/FGM',
    aliases: ['Assisted Basket Rate', 'Assisted %', 'Team Assist Rate'],
    name: 'Assisted Basket Rate',
    sports: ['mbb', 'wbb'],
    category: 'Playmaking & Ball Security',
    short: 'Percentage of a team’s made field goals that come off an assist.',
    plainEnglish:
      'Measures ball movement and unselfish team offense by showing how often baskets are created via passing rather than one-on-one isolation. Higher rates usually signal crisp spacing and shared scoring.',
    formula: 'Team Assists / Team Field Goals Made × 100',
    benchmark: '52% = average · 60%+ = strong passing & ball movement',
    higherIsBetter: true,
  },
  {
    id: 'disruptionIndex',
    abbr: 'Disruption',
    aliases: ['Defensive Disruption', 'Disruption Index', 'Def Disruption', 'Defense Pillar'],
    name: 'Defensive Disruption',
    sports: ['mbb', 'wbb'],
    category: 'Defense & Havoc',
    short: 'Combined rate of steals, blocks, and forced turnovers generated by the defense.',
    plainEnglish:
      'Captures how aggressively a defense pressures ball handlers, jumps passing lanes, and contests shots at the rim. High disruption fuels transition scoring and knocks opponents out of rhythm.',
    formula: 'Steals + Blocks + Forced Turnovers per game or per 100 possessions',
    benchmark: 'Higher = more active, pressure-oriented defense',
    higherIsBetter: true,
  },
  {
    id: 'effectiveRotation',
    abbr: 'Eff. Rotation',
    aliases: ['Effective Rotation', 'Effective Rotation Size', 'Rotation Depth', 'Bench Depth'],
    name: 'Effective Rotation Size',
    sports: ['mbb', 'wbb'],
    category: 'Rebounding & Rotation',
    short: 'The effective number of players sharing meaningful game minutes.',
    plainEnglish:
      'Calculates the inverse of minute concentration (1 / HHI) to tell you how deep a coach’s real rotation is, ignoring garbage-time appearances. Deeper rotations help teams stay fresh across conference play and tournaments.',
    formula: '1 / Σ(Player Minute Share²)',
    benchmark: '6.5–7.5 = tight rotation · 8.0–9.5 = deep, balanced bench',
    higherIsBetter: 'context',
  },
  {
    id: 'q3Surge',
    abbr: 'Q3 Margin',
    aliases: ['3rd-Quarter Margin', 'Q3 Surge', '3Q Margin', 'Quarter Margin'],
    name: '3rd-Quarter Margin',
    sports: ['wbb'],
    category: 'Efficiency & Tempo',
    short: 'Average point differential in the 3rd quarter, highlighting halftime adjustments.',
    plainEnglish:
      'Tracks how women’s basketball performs coming out of the locker room after halftime. Consistently winning the 3rd quarter reflects strong coaching adjustments, conditioning, and focus.',
    formula: 'Average (USD Q3 Points − Opponent Q3 Points)',
    benchmark: '0.0 = even · +2.0+ per game = strong post-halftime edge',
    higherIsBetter: true,
  },
  {
    id: 'clutchRecord',
    abbr: 'Clutch',
    aliases: ['Close-Game Record', 'Clutch Record', 'Clutch (≤5/OT)', 'Close Games'],
    name: 'Close-Game Record',
    sports: ['mbb', 'wbb', 'football'],
    category: 'Core & Cross-Sport',
    short: 'Team win-loss record in tight games decided by one or two possessions (or overtime).',
    plainEnglish:
      'Isolates performance when games come down to the final minutes—typically decided by 5 to 8 points or overtime in basketball and one score in football. It highlights late-game poise, free-throw shooting, and execution.',
    benchmark: 'Above .500 in close games shows strong late-game execution',
    higherIsBetter: true,
  },
  {
    id: 'pfPer40',
    abbr: 'PF/40',
    aliases: ['Fouls/40', 'Personal Fouls per 40', 'Foul Rate'],
    name: 'Personal Fouls per 40 Minutes',
    sports: ['mbb', 'wbb'],
    category: 'Defense & Havoc',
    short: 'Average personal fouls committed per 40 minutes played—lower keeps players on the court.',
    plainEnglish:
      'Tracks defensive discipline by scaling fouls to playing time. Players who stay under 3.0 fouls per 40 avoid bench time from foul trouble and keep opponents off the free-throw line.',
    formula: '(Personal Fouls / Minutes Played) × 40',
    benchmark: 'Lower is better · <2.5 = very disciplined · >4.5 = frequent foul trouble',
    higherIsBetter: false,
  },

  // ===========================================================================
  // WOMEN'S VOLLEYBALL
  // ===========================================================================
  {
    id: 'hitPct',
    abbr: 'Hit%',
    aliases: ['Hitting %', 'Hitting Percentage', 'Hitting Efficiency', 'Team Hitting Efficiency', 'Match Hit%', 'Opp Hit%'],
    name: 'Hitting Percentage',
    sports: ['wvb'],
    category: 'Attack & Efficiency',
    short: 'Net attacking efficiency calculated as kills minus attack errors divided by total swings.',
    plainEnglish:
      'Measures how productively an attacker or team scores when swinging, rewarding kills while penalizing hitting errors. Written like a baseball batting average (e.g., .250), it is the core measure of volleyball offense.',
    formula: '(Kills − Attack Errors) / Total Attempts',
    benchmark: '.200 = solid team · .250+ = strong · Middle blockers often hit .300+',
    higherIsBetter: true,
  },
  {
    id: 'killPct',
    abbr: 'Kill%',
    aliases: ['Kill Percentage', 'K%', 'K', 'Kills', 'K/S'],
    name: 'Kill Percentage',
    sports: ['wvb'],
    category: 'Attack & Efficiency',
    short: 'Percentage of attack swings that immediately hit the floor for a point.',
    plainEnglish:
      'Shows pure point-scoring frequency on attacks without subtracting errors. Reading Kill% alongside Error% tells you whether an attacker is terminating rallies cleanly or taking high-risk swings.',
    formula: 'Kills / Total Attack Attempts × 100',
    benchmark: '35% = solid pin hitter · 40%+ = strong · 45%+ = elite',
    higherIsBetter: true,
  },
  {
    id: 'errorPct',
    abbr: 'Err%',
    aliases: ['Attack Error Rate', 'Error%', 'E', 'TA', 'Attack Errors'],
    name: 'Attack Error Rate',
    sports: ['wvb'],
    category: 'Attack & Efficiency',
    short: 'Percentage of attack attempts that go out of bounds, into the net, or get blocked—lower is better.',
    plainEnglish:
      'Measures how often swings hand an immediate point to the opponent through hitting mistakes or blocks. Clean attackers keep their error rate low even against tough double blocks.',
    formula: 'Attack Errors / Total Attack Attempts × 100',
    benchmark: 'Lower is better · Under 12% = very clean · Over 18% = high-error',
    higherIsBetter: false,
  },
  {
    id: 'sideoutPct',
    abbr: 'Sideout%',
    aliases: ['Sideout Percentage', 'Sideout', 'SO%', 'Match Sideout%', '5-Match Roll Sideout%'],
    name: 'Sideout Percentage',
    sports: ['wvb'],
    category: 'Serve, Receive & Defense',
    short: 'Percentage of rallies a team wins when receiving the opponent’s serve.',
    plainEnglish:
      'Measures how reliably a team passes the serve, runs its offense, and wins the rally to regain the serve. Winning sideouts consistently stops opponent scoring runs and keeps sets under control.',
    formula: 'Points Won on Serve Receive / Opponent Serves Received × 100',
    benchmark: '58–60% = solid D-I · 64%+ = strong offense · 68%+ = dominant',
    higherIsBetter: true,
  },
  {
    id: 'breakPointPct',
    abbr: 'BP%',
    aliases: ['Break-Point %', 'Break Point %', 'Break-Point Percentage'],
    name: 'Break-Point Percentage',
    sports: ['wvb'],
    category: 'Serve, Receive & Defense',
    short: 'Percentage of rallies a team wins while serving, driven by tough serves, blocks, and digs.',
    plainEnglish:
      'Measures how often a team scores points on its own serve instead of trading sideouts. Winning break points creates separation on the scoreboard through aces, net blocks, and transition kills.',
    formula: 'Points Won While Serving / Total Team Serves × 100',
    benchmark: '38–40% = average · 44%+ = strong serving & defense',
    higherIsBetter: true,
  },
  {
    id: 'acesPerSet',
    abbr: 'SA/S',
    aliases: ['Aces/Set', 'Aces/S', 'Aces', 'Service Aces'],
    name: 'Service Aces per Set',
    sports: ['wvb'],
    category: 'Serve, Receive & Defense',
    short: 'Average serves per set that score a point outright without being returned.',
    plainEnglish:
      'Tracks direct points won from the service line through pace, float movement, or sharp placement. High ace rates put immediate pressure on opponent passers.',
    formula: 'Service Aces / Sets Played',
    benchmark: 'Player: 0.25+ strong · Team: 1.50+/set strong',
    higherIsBetter: true,
  },
  {
    id: 'aceToError',
    abbr: 'Ace:SE',
    aliases: ['Ace-to-Error', 'Ace/SE', 'Ace-to-Error Ratio', 'SE', 'Service Errors'],
    name: 'Ace-to-Error Ratio',
    sports: ['wvb'],
    category: 'Serve, Receive & Defense',
    short: 'Service aces divided by service errors—showing the reward versus risk of serving aggressively.',
    plainEnglish:
      'Compares free points earned via aces against free points given away via missed serves. A ratio near or above 1.00 means a server is generating tough pressure without hurting the team with errors.',
    formula: 'Service Aces / Service Errors',
    benchmark: '0.60–0.80 = typical aggressive server · 1.00+ = very sharp',
    higherIsBetter: true,
  },
  {
    id: 'servicePressure',
    abbr: 'Serve Press.',
    aliases: ['Service Pressure', 'Serve Pressure', 'Serve Efficiency'],
    name: 'Service Pressure',
    sports: ['wvb'],
    category: 'Serve, Receive & Defense',
    short: 'Measures how effectively a team’s serves disrupt opponent passing and create break-point chances.',
    plainEnglish:
      'Looks at ace generation, service error control, and opponent sideout suppression together. Tough serving forces opponents out of system, making their attacks far easier to block and dig.',
    benchmark: 'Higher = tougher serves that keep opponents out of system',
    higherIsBetter: true,
  },
  {
    id: 'recPct',
    abbr: 'Rec%',
    aliases: ['Reception %', 'Reception Percentage', 'Serve Receive %', 'Rec Att', 'RE'],
    name: 'Reception Percentage',
    sports: ['wvb'],
    category: 'Serve, Receive & Defense',
    short: 'Percentage of opponent serves passed cleanly without giving up an ace.',
    plainEnglish:
      'Shows first-contact reliability for liberos and outside hitters handling opponent serves. Clean passing lets the setter run all three front-row attackers smoothly.',
    formula: '(Reception Attempts − Reception Errors) / Reception Attempts × 100',
    benchmark: '93% = solid · 95%+ = steady · 97%+ = standout passer',
    higherIsBetter: true,
  },
  {
    id: 'digsPerSet',
    abbr: 'Digs/S',
    aliases: ['Digs per Set', 'D/S', 'Digs/Set', 'Digs'],
    name: 'Digs per Set',
    sports: ['wvb'],
    category: 'Serve, Receive & Defense',
    short: 'Average opponent attacks kept alive off the floor per set.',
    plainEnglish:
      'Measures floor defense and hustle by counting how often a player prevents an opponent spike from hitting the court. Liberos lead this category and keep rallies alive for transition kills.',
    formula: 'Total Digs / Sets Played',
    benchmark: 'Libero: 4.0+ strong · 5.0+ elite | Team: 15.0+ strong',
    higherIsBetter: true,
  },
  {
    id: 'blocksPerSet',
    abbr: 'Blk/S',
    aliases: ['Blocks per Set', 'Blk / Set', 'B/S', 'Blocks/Set'],
    name: 'Blocks per Set',
    sports: ['wvb'],
    category: 'Serve, Receive & Defense',
    short: 'Average total blocks recorded at the net per set played.',
    plainEnglish:
      'Tracks net defense by showing how often a player or team stuffs opposing hitters for a point. Strong blocking both scores directly and funnels attacks straight to back-row defenders.',
    formula: '(Block Solos + 0.5 × Block Assists) / Sets Played',
    benchmark: 'Middle blocker: 1.00+ strong · Team: 2.20+/set strong',
    higherIsBetter: true,
  },
  {
    id: 'totalBlocks',
    abbr: 'Total Blk',
    aliases: ['Total Blocks', 'TB', 'BS', 'BA', 'BE', 'Blocks'],
    name: 'Total Blocks (BS + 0.5 BA)',
    sports: ['wvb'],
    category: 'Serve, Receive & Defense',
    short: 'Standard NCAA team block count: each solo block counts as 1 and each two-player block assist counts as 0.5.',
    plainEnglish:
      'Combines solo blocks (BS) and shared block assists (BA) without double-counting two blockers on the same play. Blocking errors (BE) occur when a blocker touches the net or crosses the centerline.',
    formula: 'Block Solos + (0.5 × Block Assists)',
    benchmark: 'Team: 8–10+ blocks in a 4-set match = strong net presence',
    higherIsBetter: true,
  },
  {
    id: 'blockToDig',
    abbr: 'Blk+Dig',
    aliases: ['Block-to-Dig', 'Floor + Net Defense', 'Def Conversion'],
    name: 'Block-to-Dig Defense',
    sports: ['wvb'],
    category: 'Serve, Receive & Defense',
    short: 'How well net blocking and back-row digging work together to hold down opponent hitting.',
    plainEnglish:
      'Connects front-row block touches with back-row digs to measure total defensive coordination. When blockers take away an angle and defenders cover the rest of the court, opponent Hit% drops sharply.',
    benchmark: 'Opponent Hit% under .180 = strong combined defense',
    higherIsBetter: true,
  },
  {
    id: 'pointsPerSet',
    abbr: 'Pts/S',
    aliases: ['Points per Set', 'PTS/S', 'Points/Set'],
    name: 'Points per Set',
    sports: ['wvb'],
    category: 'Attack & Efficiency',
    short: 'Total direct points scored per set from kills, service aces, and blocks.',
    plainEnglish:
      'Credits every way a player puts a point on the board directly—combining kills, aces, solo blocks, and half-credit for block assists. It gives an all-around view of a player’s scoring impact.',
    formula: '(Kills + Aces + BS + 0.5 × BA) / Sets Played',
    benchmark: '3.0+ = strong contributor · 4.0+ = primary scoring leader',
    higherIsBetter: true,
  },
  {
    id: 'assistsPerSet',
    abbr: 'A/S',
    aliases: ['Assists per Set', 'Ast/S', 'Assists/Set', 'Assists'],
    name: 'Assists per Set',
    sports: ['wvb'],
    category: 'Attack & Efficiency',
    short: 'Average sets delivered per set that lead directly to a teammate’s kill.',
    plainEnglish:
      'Measures a setter’s playmaking volume and tempo control. In a single-setter (5–1) offense, the primary setter typically averages 9 to 11+ assists per set; in a two-setter (6–2) system, each setter usually averages 5 to 6.',
    formula: 'Assists / Sets Played',
    benchmark: '5–1 setter: 9.5+ strong · 10.5+ elite | 6–2 setter: 5.5+ strong',
    higherIsBetter: true,
  },
  {
    id: 'setsPlayed',
    abbr: 'SP',
    aliases: ['Sets Played', 'Sets'],
    name: 'Sets Played',
    sports: ['wvb'],
    category: 'Match Flow & Sets',
    short: 'Total individual sets in which a volleyball player appeared.',
    plainEnglish:
      'Because volleyball matches can last 3, 4, or 5 sets, per-set averages are much fairer than per-match totals. Sets Played (SP) is the denominator behind K/S, Digs/S, Blk/S, and Pts/S.',
    benchmark: 'Matches last 3–5 sets; regular starters appear in nearly every team set',
    higherIsBetter: 'context',
  },
  {
    id: 'sweepRate',
    abbr: 'Sweep%',
    aliases: ['3-0 Sweeps', '3–0 Sweeps', 'Sweep Rate', '3-0 Sweep Rate'],
    name: '3–0 Sweep Rate',
    sports: ['wvb'],
    category: 'Match Flow & Sets',
    short: 'Percentage of matches won in three straight sets without dropping a frame.',
    plainEnglish:
      'Tracks how often a team closes out opponents cleanly in straight sets. High sweep rates indicate consistent focus from start to finish and save energy across weekend road trips.',
    formula: '3–0 Wins / Total Matches × 100',
    benchmark: '30%+ = strong · 45%+ = dominant conference pace',
    higherIsBetter: true,
  },
  {
    id: 'deuceSets',
    abbr: 'Deuce Sets',
    aliases: ['Extended Sets', 'Extra Points', '25+ Sets', 'Clutch Sets'],
    name: 'Extended (Deuce) Sets',
    sports: ['wvb'],
    category: 'Match Flow & Sets',
    short: 'Record in high-pressure sets that go past 25 points (or past 15 in Set 5) because teams must win by two.',
    plainEnglish:
      'Captures how a team handles win-by-two overtime finishes at the end of tight sets. Winning extended sets comes down to clean passing, smart shot selection, and steady serving under pressure.',
    benchmark: 'Winning >50% of extended sets signals strong late-set composure',
    higherIsBetter: true,
  },
  {
    id: 'attackShare',
    abbr: 'Atk Share%',
    aliases: ['Attack Share', 'Swing Share', 'TA Share'],
    name: 'Attack Share',
    sports: ['wvb'],
    category: 'Attack & Efficiency',
    short: 'Percentage of the team’s total attack swings taken by one hitter.',
    plainEnglish:
      'Shows how heavily the setter leans on an attacker as a primary outlet. Outside hitters typically carry the largest share (25–35%), while middle blockers take fewer swings at higher efficiency.',
    formula: 'Player Attack Attempts / Team Attack Attempts × 100',
    benchmark: '20–30% = primary pin hitter · 12–18% = active middle or right-side',
    higherIsBetter: 'context',
  },
  {
    id: 'attackBalance',
    abbr: 'Off. Balance',
    aliases: ['Offensive Balance', 'Setter Distribution'],
    name: 'Offensive Balance',
    sports: ['wvb'],
    category: 'Attack & Efficiency',
    short: 'How evenly the setter distributes attack attempts across all front-row and back-row hitters.',
    plainEnglish:
      'Uses distribution entropy across hitters to measure how predictable or varied the attack is. When four or five hitters get regular swings, opposing blockers cannot camp on one player.',
    formula: 'Normalized Shannon Entropy of attack attempts across hitters (0–100%)',
    benchmark: '75%+ = well-balanced attack · Under 65% = heavily reliant on 1–2 hitters',
    higherIsBetter: true,
  },

  // ===========================================================================
  // WOMEN'S SOCCER
  // ===========================================================================
  {
    id: 'xg',
    abbr: 'xG',
    aliases: ['Expected Goals', 'USD xG', 'Est. xG', 'Rolling 5M USD xG'],
    name: 'Expected Goals (xG)',
    sports: ['wsoc'],
    category: 'Expected Goals & Attack',
    short: 'Estimates how many goals a team or player would typically score given their shot volume and quality.',
    plainEnglish:
      'Assigns a goal probability to shots based on whether they are on target, set-piece pressure, and penalty kicks. Because soccer is low-scoring, xG reveals whether a team is creating genuinely dangerous chances even when shots hit the post.',
    formula: 'Estimated goal probability summed across shots on goal, off-target shots, corners, and PKs',
    benchmark: '1.2–1.5 xG/match = solid · 1.8+ xG/match = dangerous attack',
    higherIsBetter: true,
  },
  {
    id: 'xga',
    abbr: 'xGA',
    aliases: ['Expected Goals Against', 'Opp xG'],
    name: 'Expected Goals Against (xGA)',
    sports: ['wsoc'],
    category: 'Expected Goals & Attack',
    short: 'Estimated goals an opponent would typically score from the chances they created—lower is better.',
    plainEnglish:
      'Measures defensive solidity by looking at the quality and volume of shots allowed rather than just the final score. Keeping xGA low means the back line is limiting opponents to tough, low-percentage looks.',
    formula: 'Estimated goal probability summed across opponent shots and set pieces',
    benchmark: 'Lower is better · Under 1.00/match = stingy defense · Under 0.80 = elite',
    higherIsBetter: false,
  },
  {
    id: 'netXg',
    abbr: 'Net xG',
    aliases: ['xG Diff', 'xGD', 'Match Net xG', 'Rolling 5M Net xG'],
    name: 'Net Expected Goals',
    sports: ['wsoc'],
    category: 'Expected Goals & Attack',
    short: 'Expected Goals created minus Expected Goals allowed—showing who controlled the better chances.',
    plainEnglish:
      'Captures the true balance of scoring chances in a match or over a season. A positive Net xG indicates the Coyotes are consistently out-chancing opponents even in tight 1–0 or drawn matches.',
    formula: 'xG For − xGA Allowed',
    benchmark: '0.00 = even · +0.40/match = strong control · +0.80+ = dominant',
    higherIsBetter: true,
  },
  {
    id: 'finishingDelta',
    abbr: 'G − xG',
    aliases: ['G - xG', 'G-xG', 'Goals Above Expected', 'Finishing Delta', 'Finishing'],
    name: 'Goals Above Expected (G − xG)',
    sports: ['wsoc'],
    category: 'Expected Goals & Attack',
    short: 'Actual goals scored minus Expected Goals—measuring clinical finishing.',
    plainEnglish:
      'Shows whether a player or team is converting chances at a higher or lower rate than average. Positive numbers reflect sharp finishing; negative numbers suggest strong chance creation that could soon turn into goals.',
    formula: 'Actual Goals Scored − Expected Goals (xG)',
    benchmark: '0.0 = right on pace · +1.5+ season = clinical finisher',
    higherIsBetter: true,
  },
  {
    id: 'goalsPrevented',
    abbr: 'Goals Prev.',
    aliases: ['Goals Prevented', 'xGA − GA', 'xGA - GA', 'PSxG+/-'],
    name: 'Goals Prevented (xGA − GA)',
    sports: ['wsoc'],
    category: 'Goalkeeping & Standings',
    short: 'Expected Goals allowed minus actual goals conceded—how many extra goals a goalkeeper saved.',
    plainEnglish:
      'Credits goalkeepers who make tough saves beyond what an average keeper would stop. A positive figure means the keeper is actively saving points for the team.',
    formula: 'Expected Goals Against (xGA) − Actual Goals Allowed (GA)',
    benchmark: '0.0 = average · +2.0+ season = standout goalkeeping',
    higherIsBetter: true,
  },
  {
    id: 'fieldTilt',
    abbr: 'Shot Share',
    aliases: ['Field Tilt', 'Shot Sh%', 'Shot Share%', 'Territorial Share', 'Rolling 5M Shot Share%'],
    name: 'Field Tilt / Shot Share',
    sports: ['wsoc'],
    category: 'Expected Goals & Attack',
    short: 'Percentage of all shots in the match taken by USD—showing territorial control.',
    plainEnglish:
      'Measures which team spent more time attacking in the opponent’s half by comparing shot volume. Consistently clearing 55% shot share signals sustained pressure and midfield control.',
    formula: 'USD Shots / (USD Shots + Opponent Shots) × 100',
    benchmark: '50% = even · 55%+ = clear territorial edge · 62%+ = dominant',
    higherIsBetter: true,
  },
  {
    id: 'sogPct',
    abbr: 'SOG%',
    aliases: ['Shots on Goal %', 'SH (SOG)', 'SOG', 'SH', 'SH/90', 'On Target %'],
    name: 'Shots on Goal %',
    sports: ['wsoc'],
    category: 'Expected Goals & Attack',
    short: 'Percentage of shots aimed on frame that force a goalkeeper save or result in a goal.',
    plainEnglish:
      'Measures shooting accuracy by comparing shots on target (SOG) to total shots attempted (SH). Testing the goalkeeper consistently forces saves, rebounds, and corner kicks.',
    formula: 'Shots on Goal / Total Shots × 100',
    benchmark: '45% = average · 52%+ = sharp accuracy on frame',
    higherIsBetter: true,
  },
  {
    id: 'shotConversion',
    abbr: 'Conv%',
    aliases: ['Shot Conversion %', 'Conversion %', 'Shot Conversion'],
    name: 'Shot Conversion %',
    sports: ['wsoc'],
    category: 'Expected Goals & Attack',
    short: 'Percentage of all shot attempts that end up in the back of the net.',
    plainEnglish:
      'Tracks how efficiently a player or team turns shot volume into goals. Because most soccer shots are blocked, saved, or miss wide, even a 12% to 15% conversion rate is very productive.',
    formula: 'Goals / Total Shots × 100',
    benchmark: '10% = solid team · 14%+ = clinical · Strikers often convert 15–20%',
    higherIsBetter: true,
  },
  {
    id: 'gaa',
    abbr: 'GAA',
    aliases: ['Goals Against Average', 'GA', 'Goals Against'],
    name: 'Goals Against Average',
    sports: ['wsoc'],
    category: 'Goalkeeping & Standings',
    short: 'Average goals allowed by a goalkeeper per 90 minutes played—lower is better.',
    plainEnglish:
      'Adjusts goals conceded for exact minutes played so keepers with partial matches are measured fairly on a full-match scale. Holding GAA near or below 1.00 gives the team a chance to win every match.',
    formula: '(Goals Allowed × 90) / Goalkeeper Minutes Played',
    benchmark: 'Lower is better · <1.20 = solid · <0.90 = standout defense & keeping',
    higherIsBetter: false,
  },
  {
    id: 'savePct',
    abbr: 'SV%',
    aliases: ['Save Percentage', 'Save%', 'SV', 'Saves'],
    name: 'Save Percentage',
    sports: ['wsoc'],
    category: 'Goalkeeping & Standings',
    short: 'Percentage of opponent shots on goal stopped by the goalkeeper.',
    plainEnglish:
      'Measures shot-stopping reliability by dividing saves by total shots on target faced. Goalkeepers stopping 78% or more of shots on frame keep their team competitive in every conference match.',
    formula: 'Saves / (Saves + Goals Allowed) × 100',
    benchmark: '75% = D-I average · 80%+ = strong · 84%+ = all-conference keeper',
    higherIsBetter: true,
  },
  {
    id: 'cleanSheet',
    abbr: 'SHO',
    aliases: ['Clean Sheet', 'Clean Sheets', 'Shutout', 'Shutouts', 'CS'],
    name: 'Clean Sheet (Shutout)',
    sports: ['wsoc'],
    category: 'Goalkeeping & Standings',
    short: 'A full match in which the team holds its opponent to zero goals.',
    plainEnglish:
      'Celebrates collective defensive organization from the goalkeeper through the back line and midfield. Recording a clean sheet guarantees at least one point in the conference standings.',
    benchmark: '30%+ of matches = solid · 45%+ = standout defensive unit',
    higherIsBetter: true,
  },
  {
    id: 'cornersPerMatch',
    abbr: 'CK',
    aliases: ['Corners', 'Corners per Match', 'Corner Kicks'],
    name: 'Corner Kicks',
    sports: ['wsoc'],
    category: 'Expected Goals & Attack',
    short: 'Set-piece kicks awarded from the corner flag when the defense last touches the ball over its own end line.',
    plainEnglish:
      'Serves as both a measure of sustained attacking pressure and a direct source of aerial scoring chances. Winning the corner-kick battle usually reflects strong wing play and box presence.',
    formula: 'Total Corner Kicks / Matches Played',
    benchmark: '4.5/match = average · 6.0+/match = heavy attacking pressure',
    higherIsBetter: true,
  },
  {
    id: 'gwg',
    abbr: 'GWG',
    aliases: ['Game-Winning Goals', 'Game Winners', 'Match Winners'],
    name: 'Game-Winning Goals',
    sports: ['wsoc'],
    category: 'Expected Goals & Attack',
    short: 'The decisive goal that puts a winning team ahead for good (one more than the opponent’s final total).',
    plainEnglish:
      'Credits the player who scores the decisive tally in a victory—for example, the 2nd goal in a 3–1 win. Players who stack game-winning goals reliably deliver in key moments.',
    benchmark: '3+ in a season = major clutch contributor',
    higherIsBetter: true,
  },
  {
    id: 'per90',
    abbr: 'Per 90',
    aliases: ['/90', 'G/90', 'A/90', 'G+A/90', 'Pts/90', 'MIN', 'Min/G', 'Per 90 Minutes'],
    name: 'Per 90 Minutes',
    sports: ['wsoc'],
    category: 'Expected Goals & Attack',
    short: 'Scales a soccer player’s stats to a full 90-minute match so starters and substitutes compare fairly.',
    plainEnglish:
      'Divides a player’s goals (G/90), assists (A/90), shots (SH/90), or points (Pts/90) by minutes played and multiplies by 90. It reveals high-impact substitutes who produce quickly whenever they enter the pitch.',
    formula: '(Stat / Minutes Played) × 90',
    benchmark: '0.50+ G+A/90 = strong attacker · 0.80+ = standout',
    higherIsBetter: true,
  },
  {
    id: 'summitPoints',
    abbr: 'Table Pts',
    aliases: ['Summit League Points', 'Summit Pts', 'League Points', '3W/1D'],
    name: 'Summit League Points',
    sports: ['wsoc'],
    category: 'Goalkeeping & Standings',
    short: 'Soccer standings points awarding 3 points for a win, 1 point for a draw, and 0 for a loss.',
    plainEnglish:
      'Determines conference table placement and Summit League tournament seeding in college soccer. Averaging 1.50+ points per conference match typically puts a team firmly in postseason contention.',
    formula: '(Wins × 3) + (Draws × 1)',
    benchmark: '1.50 pts/match = solid · 2.00+ pts/match = title contender',
    higherIsBetter: true,
  },
  {
    id: 'soccerPoints',
    abbr: 'Pts',
    aliases: ['G', 'A', 'G+A', 'Goals', 'Assists', 'Soccer Points', 'Player Points'],
    name: 'Soccer Player Points (2G + 1A)',
    sports: ['wsoc'],
    category: 'Expected Goals & Attack',
    short: 'NCAA soccer individual scoring total: 2 points for every goal (G) and 1 point for every assist (A).',
    plainEnglish:
      'Combines goal scoring and playmaking into the official NCAA individual scoring stat. Unlike basketball points, each soccer goal counts as two points and each assist counts as one.',
    formula: '(Goals × 2) + Assists',
    benchmark: '10+ points in a season = key attacker · 20+ = all-conference scorer',
    higherIsBetter: true,
  },
  {
    id: 'cardsDiscipline',
    abbr: 'YC / RC',
    aliases: ['YC', 'RC', 'Yellow Cards', 'Red Cards', 'Cards'],
    name: 'Yellow & Red Cards',
    sports: ['wsoc'],
    category: 'Goalkeeping & Standings',
    short: 'Referee cautions for fouls—a yellow card (YC) is a warning, while a red card (RC) ejects the player.',
    plainEnglish:
      'Tracks on-field discipline across the season. Two yellow cards in one match equal a red card, forcing the team to play short-handed for the rest of the match.',
    benchmark: 'Lower is better · 0 red cards = disciplined team play',
    higherIsBetter: false,
  },
];

// Fast O(1) lookup by ID
export const STAT_BY_ID = Object.freeze(
  STAT_DICTIONARY.reduce((acc, entry) => {
    acc[entry.id] = entry;
    return acc;
  }, {})
);

const SPORT_NORMALIZE_MAP = {
  all: null,
  overview: null,
  hub: null,
  general: 'general',
  fb: 'football',
  football: 'football',
  mbb: 'mbb',
  mensbasketball: 'mbb',
  'mens-basketball': 'mbb',
  wbb: 'wbb',
  womensbasketball: 'wbb',
  'womens-basketball': 'wbb',
  wvb: 'wvb',
  volleyball: 'wvb',
  womensvolleyball: 'wvb',
  'womens-volleyball': 'wvb',
  wsoc: 'wsoc',
  soccer: 'wsoc',
  womenssoccer: 'wsoc',
  'womens-soccer': 'wsoc',
};

function normalizeSportKey(sport) {
  if (!sport || typeof sport !== 'string') return null;
  const key = sport.trim().toLowerCase().replace(/\s+/g, '');
  return key in SPORT_NORMALIZE_MAP ? SPORT_NORMALIZE_MAP[key] : key;
}

function normalizeLookupToken(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .trim()
    .toLowerCase()
    // Normalize unicode minus/en-dash/em-dash to ASCII hyphen
    .replace(/[\u2212\u2013\u2014]/g, '-')
    // Collapse repeated whitespace
    .replace(/\s+/g, ' ');
}

function stripLooseToken(raw) {
  return normalizeLookupToken(raw)
    .replace(/\([^)]*\)/g, '') // drop parenthetical annotations like "(40%)" or "(Game)"
    .replace(/[^a-z0-9%+/:-]/g, '')
    .trim();
}

// Prebuild lookup buckets for exact and loose matching
const LOOKUP_EXACT = new Map();
const LOOKUP_LOOSE = new Map();

function indexToken(map, token, entry, priority) {
  if (!token) return;
  let list = map.get(token);
  if (!list) {
    list = [];
    map.set(token, list);
  }
  if (!list.some((item) => item.entry.id === entry.id)) {
    list.push({ entry, priority });
  }
}

for (const entry of STAT_DICTIONARY) {
  // Priority: 1 = id, 2 = abbr, 3 = alias, 4 = full name
  indexToken(LOOKUP_EXACT, normalizeLookupToken(entry.id), entry, 1);
  indexToken(LOOKUP_EXACT, normalizeLookupToken(entry.abbr), entry, 2);
  for (const alias of entry.aliases || []) {
    indexToken(LOOKUP_EXACT, normalizeLookupToken(alias), entry, 3);
  }
  indexToken(LOOKUP_EXACT, normalizeLookupToken(entry.name), entry, 4);

  indexToken(LOOKUP_LOOSE, stripLooseToken(entry.id), entry, 1);
  indexToken(LOOKUP_LOOSE, stripLooseToken(entry.abbr), entry, 2);
  for (const alias of entry.aliases || []) {
    indexToken(LOOKUP_LOOSE, stripLooseToken(alias), entry, 3);
  }
  indexToken(LOOKUP_LOOSE, stripLooseToken(entry.name), entry, 4);
}

function pickBestCandidate(candidates, sportKey) {
  if (!candidates || candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0].entry;

  const scored = candidates.map(({ entry, priority }) => {
    let sportScore = 2; // fallback non-matching sport
    if (sportKey) {
      if (entry.sports.includes(sportKey)) {
        // Prefer sport-specific entry over a generic cross-sport entry if both match
        sportScore = entry.sports.includes('general') ? 0.5 : 0;
      } else if (entry.sports.includes('general')) {
        sportScore = 1;
      }
    } else if (entry.sports.includes('general')) {
      sportScore = 0.5;
    }
    return { entry, score: sportScore * 10 + priority };
  });

  scored.sort((a, b) => a.score - b.score);
  return scored[0].entry;
}

/**
 * Smart lookup by stat id, abbreviation, column label, or alias.
 * Prefers sport-specific entries when an abbreviation is shared across sports
 * (e.g. "FG%" in basketball vs football kicking, "Pts" in soccer vs basketball).
 *
 * @param {string} keyOrLabel
 * @param {string} [sport] - 'football' | 'mbb' | 'wbb' | 'wvb' | 'wsoc' | 'general'
 * @returns {object|null}
 */
export function findStatEntry(keyOrLabel, sport) {
  if (!keyOrLabel || typeof keyOrLabel !== 'string') return null;

  // Direct O(1) ID hit first
  if (Object.prototype.hasOwnProperty.call(STAT_BY_ID, keyOrLabel)) {
    return STAT_BY_ID[keyOrLabel];
  }

  const sportKey = normalizeSportKey(sport);
  const exactToken = normalizeLookupToken(keyOrLabel);
  if (!exactToken) return null;

  const exactMatches = LOOKUP_EXACT.get(exactToken);
  if (exactMatches) {
    return pickBestCandidate(exactMatches, sportKey);
  }

  const looseToken = stripLooseToken(keyOrLabel);
  if (looseToken) {
    const looseMatches = LOOKUP_LOOSE.get(looseToken);
    if (looseMatches) {
      return pickBestCandidate(looseMatches, sportKey);
    }
  }

  return null;
}

/**
 * Filter dictionary entries for a specific sport tab in the Stat Guide drawer.
 * When sport is 'all' or empty, returns all entries.
 *
 * @param {string} [sport='all']
 * @returns {Array<object>}
 */
export function getStatsBySport(sport = 'all') {
  const sportKey = normalizeSportKey(sport);
  if (!sportKey) return STAT_DICTIONARY;
  return STAT_DICTIONARY.filter((entry) => entry.sports.includes(sportKey));
}

/**
 * Search dictionary entries by keyword across abbreviation, name, aliases,
 * plain-English explanations, and category, optionally scoped to a sport.
 *
 * @param {string} query
 * @param {string} [sport='all']
 * @returns {Array<object>}
 */
export function searchStats(query, sport = 'all') {
  const pool = getStatsBySport(sport);
  const q = normalizeLookupToken(query);
  if (!q) return pool;

  const matches = [];
  for (const entry of pool) {
    const abbr = normalizeLookupToken(entry.abbr);
    const name = normalizeLookupToken(entry.name);
    const id = normalizeLookupToken(entry.id);
    const aliases = (entry.aliases || []).map(normalizeLookupToken);
    const short = normalizeLookupToken(entry.short);
    const plain = normalizeLookupToken(entry.plainEnglish);
    const cat = normalizeLookupToken(entry.category);

    let rank = 99;
    if (abbr === q || id === q || aliases.includes(q)) rank = 1;
    else if (abbr.startsWith(q) || name.startsWith(q)) rank = 2;
    else if (name.includes(q) || aliases.some((a) => a.includes(q))) rank = 3;
    else if (cat.includes(q) || short.includes(q) || plain.includes(q)) rank = 4;

    if (rank < 99) {
      matches.push({ entry, rank });
    }
  }

  matches.sort((a, b) => a.rank - b.rank || a.entry.name.localeCompare(b.entry.name));
  return matches.map((m) => m.entry);
}

export default STAT_DICTIONARY;
