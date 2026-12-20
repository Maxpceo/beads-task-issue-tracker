> *This document was written by the original author, Laurent Chapin. It is preserved here as the foundational design philosophy of the project.*

# Philosophy: A Human Window into AI-Piloted Work

## Core Purpose

Beads Task-Issue Tracker is **a human control panel** for an AI-native issue tracker.

The Beads CLI (`bd`) is designed for AI agents — they create issues, update statuses, and pilot workflows programmatically. This application gives humans the visibility and controls to observe what the AI is driving, and to step in when needed.

## Following the CLI, Not Leading It

This application reads what the CLI writes and presents it for humans. It does not define the issue format, the database schema, or the sync protocol.

When the CLI evolves, we adapt. When it adds features, we surface them. But if the CLI becomes purely machine-to-machine with no human-interpretable output, we freeze at the last meaningful version. The goal is human readability.

## Design Principle: Observe and Edit

Two complementary roles:

1. **Observe** — dashboards, issue lists, change detection
2. **Edit** — create, update, comment, reassign, close

The AI pilots through the CLI, the human monitors and corrects through this app. This is a control panel, not a workspace — lightweight, fast to open, immediately useful.

---

*Laurent Chapin*
