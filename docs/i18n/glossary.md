# Cascadia PLM Glossary

## Core terms

| English / Concept          | Explain                                                                                                                                                      | zh-CN          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| Program                    | Top-level organizational and permission boundary that groups designs and their members.                                                                      | 项目           |
| Design                     | Version container that holds branches, commits and items.                                                                                                    | 设计空间       |
| Design Family              | Container design that groups related designs; it holds no items or branches itself.                                                                          | 设计族         |
| Design Library             | Design that holds reusable library items; the global standard library is accessible to all users.                                                            | 设计库         |
| Workspace                  | Personal isolated branch for making changes without touching other branches.                                                                                 | 工作区         |
| Part                       | Physical or logical component in a product structure.                                                                                                        | 零件           |
| Document                   | Version-controlled container for engineering documents.                                                                                                      | 文档           |
| BOM                        | Bill of materials: the lines and quantities that make up an assembly.                                                                                        | 物料清单 (BOM) |
| ChangeOrder / ECO          | Engineering change order that controls and releases changes to items.                                                                                        | 工程变更单     |
| Check-out                  | Lock an item's working copy for one user to edit.                                                                                                            | 检出           |
| Check-in                   | Release the check-out lock and record the changes on the branch.                                                                                             | 检入           |
| Revision                   | Lettered revision identifier of an item; a new revision is assigned on release.                                                                              | 修订           |
| Version                    | Historical state of an item on a branch or commit.                                                                                                           | 版本           |
| Lifecycle                  | State machine that defines an item's states, transitions and approvals.                                                                                      | 生命周期       |
| Driver / Driving lifecycle | A lifecycle definition used as a change-order workflow; it drives Driven lifecycles and controls their items' state changes.                                 | 驱动工作流     |
| Execution / Make           | A named, complete set of option selections stored on one Part revision, identified by an MK code (e.g. MK1). Not a revision.                                 | 配置组合       |
| Digital Thread             | The cross-domain traceability graph around an item: requirements, validation, engineering (EBOM), manufacturing (MBOM) and physical, with its relationships. | 数字主线       |
| Physical (thread domain)   | The physical / as-built lane of the digital thread: physical parts, work orders and what was actually produced.                                              | 实物对象       |
